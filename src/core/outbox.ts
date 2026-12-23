import type { LoggedAttempt } from "./evidence.ts";
import { NO_CONTROLS, withAction, withoutAction, type Action, type Controls } from "./remedies.ts";
import type { MessageState, Sql } from "./relay.ts";
import type { AttemptResult } from "./types.ts";

const S = 1000, M = 60 * S, H = 60 * M;
/** About 24 hours in total, then the event is set aside for a person. */
export const RETRY_DELAYS_MS = [5 * S, 30 * S, 2 * M, 10 * M, 30 * M, H, 2 * H, 4 * H, 8 * H, 8 * H];
export const MAX_TRIES = RETRY_DELAYS_MS.length + 1;
const BATCH = 25;
/** Longer than the delivery timeout, so a lease only expires when the relay itself died. */
const LEASE_MS = 30 * S;
const SECRET_OVERLAP_MS = 24 * H;
/** While paused, one event is tried this often. */
const PROBE_MS = M;
const EXCERPT = 400;
const ALERT_TRIES = 3;

export interface OutboxEvent {
  seq: number;
  id: string;
  type: string;
  bytes: number;
  state: MessageState;
  attempts: number;
  createdAt: number;
  nextAt: number;
}
export interface OutboxAttempt extends AttemptResult { n: number; sentAt: number }
export interface Endpoint { url: string; verified: boolean }
export interface OutboxCounts { pending: number; retrying: number; delivered: number; attention: number }
/** One hour of delivery tries. */
export interface HealthHour { at: number; ok: number; failed: number; ms: number }
export type Deliver = (event: { id: string; payload: string }, url: string, secrets: string[], timeoutMs: number) => Promise<AttemptResult>;

const EVENT = `seq, id, type, bytes, state, attempts, created_at AS createdAt, next_at AS nextAt`;
const ok = (status: number | null) => status !== null && status >= 200 && status < 300;

function newSecret(): string {
  return `whsec_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;
}

/** At-least-once delivery of real events to one endpoint. Every step is stored before the next one depends on it. */
export class Outbox {
  private readonly sql: Sql;
  private readonly random: () => number;

  constructor(sql: Sql, random: () => number = Math.random) {
    this.sql = sql;
    this.random = random;
    sql.all(`CREATE TABLE IF NOT EXISTS events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, dedup_key TEXT UNIQUE,
      type TEXT NOT NULL, payload TEXT NOT NULL, bytes INTEGER NOT NULL, state TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
      next_at INTEGER NOT NULL, lease_until INTEGER NOT NULL DEFAULT 0)`);
    sql.all(`CREATE INDEX IF NOT EXISTS events_due ON events (state, next_at)`);
    sql.all(`CREATE INDEX IF NOT EXISTS events_age ON events (created_at)`);
    sql.all(`CREATE TABLE IF NOT EXISTS attempts (
      n INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL, sent_at INTEGER NOT NULL,
      status INTEGER, body TEXT NOT NULL, duration_ms INTEGER NOT NULL, server_time INTEGER)`);
    sql.all(`CREATE INDEX IF NOT EXISTS attempts_event ON attempts (event_id)`);
    // Kept apart from the attempts, so showing a day of health never reads thousands of rows.
    sql.all(`CREATE TABLE IF NOT EXISTS hours (hour INTEGER PRIMARY KEY, ok INTEGER NOT NULL, failed INTEGER NOT NULL, ms INTEGER NOT NULL)`);
    sql.all(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  }

  get<T>(key: string): T | null {
    const row = this.sql.all<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, key)[0];
    return row ? (JSON.parse(row.value) as T) : null;
  }

  set(key: string, value: unknown): void {
    this.sql.all(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, key, JSON.stringify(value));
  }

  get endpoint(): Endpoint | null {
    return this.get<Endpoint>("endpoint");
  }

  /** A new address starts unverified, so waiting events are held rather than sent to it. */
  setEndpoint(url: string, now: number): void {
    if (this.endpoint?.url === url) return;
    this.sql.transaction(() => {
      this.set("endpoint", { url, verified: false });
      this.sql.all(`UPDATE events SET attempts = 0, next_at = ? WHERE state = 'pending'`, now);
      // A try already on its way goes to the old address. If it fails, it doesn't count.
      this.sql.all(`UPDATE events SET attempts = 0 WHERE state = 'in_flight'`);
    });
  }

  /** Takes the address that answered: it may have been changed while we waited for the answer. */
  markVerified(url: string, now: number): boolean {
    if (this.endpoint?.url !== url) return false;
    this.set("endpoint", { url, verified: true });
    this.sql.all(`UPDATE events SET next_at = MIN(next_at, ?) WHERE state = 'pending'`, now);
    return true;
  }

  /** Current secret first. The previous one keeps signing for 24 hours after a rotation. */
  secrets(now: number): string[] {
    let current = this.get<string>("secret");
    if (!current) this.set("secret", (current = newSecret()));
    const old = this.get<{ secret: string; until: number }>("oldSecret");
    return old && old.until > now ? [current, old.secret] : [current];
  }

  rotateSecret(now: number): string {
    const [current] = this.secrets(now);
    const next = newSecret();
    this.sql.transaction(() => {
      this.set("oldSecret", { secret: current, until: now + SECRET_OVERLAP_MS });
      this.set("secret", next);
    });
    return next;
  }

  /** Stores the event. The caller may only acknowledge it once this returns. */
  accept(event: { id: string; type: string; payload: string; key: string | null }, now: number): { id: string; duplicate: boolean } {
    return this.sql.transaction(() => {
      if (event.key !== null) {
        const known = this.sql.all<{ id: string }>(`SELECT id FROM events WHERE dedup_key = ?`, event.key)[0];
        if (known) return { id: known.id, duplicate: true };
      }
      this.sql.all(
        `INSERT INTO events (id, dedup_key, type, payload, bytes, state, created_at, next_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
        event.id, event.key, event.type, event.payload, new TextEncoder().encode(event.payload).length, now, now,
      );
      return { id: event.id, duplicate: false };
    });
  }

  get controls(): Controls {
    return this.get<Controls>("controls") ?? NO_CONTROLS;
  }

  control(action: Action, on: boolean, now: number): void {
    this.sql.transaction(() => {
      if (on && action.kind === "resend") this.replayAll(now);
      this.set("controls", (on ? withAction : withoutAction)(this.controls, action));
      if (action.kind === "pause") {
        this.set("probeAt", now);
        if (!on) this.resume(now);
      }
    });
  }

  /** Waiting events go out now rather than at a retry time chosen during the outage. */
  private resume(now: number): void {
    this.set("controls", { ...this.controls, paused: false });
    this.sql.all(`UPDATE events SET next_at = MIN(next_at, ?) WHERE state = 'pending'`, now);
  }

  /** The earliest the settings allow another batch. */
  private get opensAt(): number {
    const { paused, perSecond } = this.controls;
    return Math.max(paused ? this.get<number>("probeAt") ?? 0 : 0, perSecond ? (this.get<number>("batchAt") ?? 0) + S : 0);
  }

  private claim(now: number): { id: string; payload: string; attempts: number }[] {
    if (now < this.opensAt) return [];
    const { paused, held, perSecond } = this.controls;
    const limit = paused ? 1 : Math.min(BATCH, perSecond ?? BATCH);
    return this.sql.transaction(() => {
      const rows = this.sql.all<{ id: string; payload: string; attempts: number }>(
        `SELECT id, payload, attempts FROM events
         WHERE (state = 'pending' AND next_at <= ? AND type NOT IN (SELECT value FROM json_each(?))) OR (state = 'in_flight' AND lease_until <= ?)
         ORDER BY next_at, seq LIMIT ?`, now, JSON.stringify(held), now, limit);
      if (rows.length && paused) this.set("probeAt", now + PROBE_MS);
      if (rows.length && perSecond) this.set("batchAt", now);
      for (const row of rows) {
        this.sql.all(`UPDATE events SET state = 'in_flight', attempts = attempts + 1, lease_until = ? WHERE id = ?`, now + LEASE_MS, row.id);
      }
      return rows;
    });
  }

  private settle(row: { id: string; attempts: number }, sentAt: number, result: AttemptResult, now: number, probe: boolean): void {
    this.sql.all(
      `INSERT INTO attempts (event_id, sent_at, status, body, duration_ms, server_time) VALUES (?, ?, ?, ?, ?, ?)`,
      row.id, sentAt, result.status, result.body, result.durationMs, result.serverTime);
    const passed = ok(result.status) ? 1 : 0;
    this.sql.all(`INSERT INTO hours (hour, ok, failed, ms) VALUES (?, ?, ?, ?)
      ON CONFLICT (hour) DO UPDATE SET ok = ok + excluded.ok, failed = failed + excluded.failed, ms = ms + excluded.ms`,
      Math.floor(sentAt / H), passed, 1 - passed, result.durationMs);
    // Read again: the tries may have been renewed while we waited for the answer.
    const tries = this.sql.all<{ attempts: number }>(`SELECT attempts FROM events WHERE id = ?`, row.id)[0]?.attempts ?? 0;
    const delay = tries === 0 ? 0 : RETRY_DELAYS_MS[tries - 1];
    if (ok(result.status)) {
      this.sql.all(`UPDATE events SET state = 'delivered' WHERE id = ?`, row.id);
      if (probe && this.controls.paused) this.resume(now);
    } else if (probe) {
      // A failed probe costs the event nothing, and lets another one be tried next.
      this.sql.all(`UPDATE events SET state = 'pending', attempts = MAX(0, attempts - 1), next_at = ? WHERE id = ?`, now, row.id);
    } else if (delay === undefined) this.sql.all(`UPDATE events SET state = 'attention' WHERE id = ?`, row.id);
    else {
      // Up to 10% either way, so retries from one outage don't all arrive together.
      const next = now + Math.round(delay * (0.9 + this.random() * 0.2));
      this.sql.all(`UPDATE events SET state = 'pending', next_at = ? WHERE id = ?`, next, row.id);
    }
  }

  async tick(clock: () => number, send: Deliver): Promise<number> {
    const { endpoint } = this;
    if (!endpoint?.verified) return 0;
    const sentAt = clock();
    const secrets = this.secrets(sentAt);
    const { paused, timeoutMs } = this.controls;
    const rows = this.claim(sentAt);
    if (rows.length === 0) return 0;
    const results = await Promise.all(rows.map((row) => send(row, endpoint.url, secrets, timeoutMs)));
    const now = clock();
    this.sql.transaction(() => rows.forEach((row, i) => this.settle(row, sentAt, results[i]!, now, paused)));
    return rows.length;
  }

  /** When there is next something to send, or null. Events held for an unverified endpoint never wake the relay. */
  nextWake(now: number): number | null {
    if (!this.endpoint?.verified) return null;
    const at = this.sql.all<{ at: number | null }>(
      `SELECT MIN(CASE state WHEN 'pending' THEN next_at ELSE lease_until END) AS at FROM events
       WHERE state = 'in_flight' OR (state = 'pending' AND type NOT IN (SELECT value FROM json_each(?)))`, JSON.stringify(this.controls.held))[0]!.at;
    return at === null ? null : Math.max(at, this.opensAt, now + 10);
  }

  /** Deletes events past the plan's history. Events still being retried are kept, however old. */
  sweep(now: number, retentionMs: number): number {
    const held = this.endpoint?.verified ? "" : `, 'pending'`;
    return this.sql.transaction(() => {
      const old = this.sql.all<{ id: string }>(
        `DELETE FROM events WHERE created_at < ? AND state IN ('delivered', 'attention'${held}) RETURNING id`, now - retentionMs);
      this.sql.all(`DELETE FROM hours WHERE hour < ?`, Math.floor(now / H) - 48);
      for (const { id } of old) this.sql.all(`DELETE FROM attempts WHERE event_id = ?`, id);
      return old.length;
    });
  }

  /** The latest attempts, oldest first, without any event's body. */
  log(since: number, limit: number): LoggedAttempt[] {
    return this.sql.all<LoggedAttempt>(
      `SELECT a.n, e.type, e.bytes, a.sent_at AS sentAt, a.status, substr(a.body, 1, ${EXCERPT}) AS body, a.duration_ms AS durationMs, a.server_time AS serverTime
       FROM attempts a JOIN events e ON e.id = a.event_id WHERE a.sent_at >= ? ORDER BY a.n DESC LIMIT ?`, since, limit).reverse();
  }

  eventOfAttempt(n: number): string | null {
    return this.sql.all<{ id: string }>(`SELECT event_id AS id FROM attempts WHERE n = ?`, n)[0]?.id ?? null;
  }

  heldCount(): number {
    return this.sql.all<{ n: number }>(
      `SELECT COUNT(*) AS n FROM events WHERE state = 'pending' AND type IN (SELECT value FROM json_each(?))`, JSON.stringify(this.controls.held))[0]!.n;
  }

  hasType(type: string): boolean {
    return this.sql.all(`SELECT 1 FROM events WHERE type = ? LIMIT 1`, type).length > 0;
  }

  oldest(): number | null {
    return this.sql.all<{ at: number | null }>(`SELECT MIN(created_at) AS at FROM events`)[0]!.at;
  }

  counts(): OutboxCounts {
    const counts: OutboxCounts = { pending: 0, retrying: 0, delivered: 0, attention: 0 };
    for (const row of this.sql.all<{ state: MessageState; tried: number; n: number }>(
      `SELECT state, attempts > 0 AS tried, COUNT(*) AS n FROM events GROUP BY 1, 2`)) {
      if (row.state === "delivered" || row.state === "attention") counts[row.state] += row.n;
      else counts[row.state === "pending" && row.tried ? "retrying" : "pending"] += row.n;
    }
    return counts;
  }

  /** The last 24 hours, oldest first. `ms` is the average time of a try. */
  health(now: number): HealthHour[] {
    const current = Math.floor(now / H);
    const rows = new Map(this.sql.all<{ hour: number; ok: number; failed: number; ms: number }>(
      `SELECT * FROM hours WHERE hour > ?`, current - 24).map((r) => [r.hour, r]));
    return Array.from({ length: 24 }, (_, i) => {
      const hour = current - 23 + i;
      const { ok = 0, failed = 0, ms = 0 } = rows.get(hour) ?? {};
      return { at: hour * H, ok, failed, ms: ok + failed ? Math.round(ms / (ok + failed)) : 0 };
    });
  }

  /**
   * Opens an incident once an event has failed three times, about three minutes in, so a short hiccup stays quiet.
   * Closes it when nothing is being retried any more. Returns the change to announce, once.
   */
  incidentChange(): { kind: "failing"; count: number } | { kind: "recovered"; attention: number } | null {
    const open = this.get<boolean>("incident") ?? false;
    const { retrying, stuck } = this.sql.all<{ retrying: number; stuck: number | null }>(
      `SELECT COUNT(*) AS retrying, SUM(attempts >= ${ALERT_TRIES}) AS stuck FROM events WHERE state = 'pending' AND attempts > 0`)[0]!;
    if (!open && stuck) {
      this.set("incident", true);
      return { kind: "failing", count: retrying };
    }
    if (open && retrying === 0) {
      this.set("incident", false);
      return { kind: "recovered", attention: this.counts().attention };
    }
    return null;
  }

  /** Newest first. `before` is the seq of the last event already shown. */
  events({ state = null, before = null, search = null, limit }: { state?: string | null; before?: number | null; search?: string | null; limit: number }): OutboxEvent[] {
    return this.sql.all<OutboxEvent>(
      `SELECT ${EVENT} FROM events WHERE state = COALESCE(?, state) AND seq < ? AND (? IS NULL OR instr(type, ?) > 0 OR instr(id, ?) = 1) ORDER BY seq DESC LIMIT ?`,
      state, before ?? Number.MAX_SAFE_INTEGER, search, search, search, limit);
  }

  event(id: string): (OutboxEvent & { payload: string; tries: OutboxAttempt[] }) | null {
    const event = this.sql.all<OutboxEvent & { payload: string }>(`SELECT ${EVENT}, payload FROM events WHERE id = ?`, id)[0];
    if (!event) return null;
    const tries = this.sql.all<OutboxAttempt>(
      `SELECT n, sent_at AS sentAt, status, body, duration_ms AS durationMs, server_time AS serverTime
       FROM attempts WHERE event_id = ? ORDER BY n DESC LIMIT 100`, id);
    return { ...event, tries };
  }

  /** Sends an event again with a fresh set of retries. False if it is missing or being sent right now. */
  replay(id: string, now: number): boolean {
    return this.sql.all(
      `UPDATE events SET state = 'pending', attempts = 0, next_at = ? WHERE id = ? AND state != 'in_flight' RETURNING id`, now, id).length > 0;
  }

  /** Forgets every event. Settings stay. */
  clear(): void {
    for (const table of ["events", "attempts", "hours"]) this.sql.all(`DELETE FROM ${table}`);
  }

  replayAll(now: number): number {
    return this.sql.all(`UPDATE events SET state = 'pending', attempts = 0, next_at = ? WHERE state = 'attention' RETURNING id`, now).length;
  }
}
