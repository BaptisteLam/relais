import { DEFAULT_CONFIG } from "./destination.ts";
import type { Attempt, AttemptResult, EventType, Message, RelayConfig } from "./types.ts";

/** Smallest SQL surface shared by Durable Object storage and node:sqlite. */
export interface Sql {
  all<T>(query: string, ...params: (string | number | null)[]): T[];
  transaction<T>(run: () => T): T;
}

export const MAX_ATTEMPTS = 10;
export const BATCH = 25;
const LEASE_MS = 5_000;
const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 8_000;
const PROBE_MS = 2_000;

export type MessageState = "pending" | "in_flight" | "delivered" | "attention";
export type Send = (message: Message, config: RelayConfig) => Promise<AttemptResult>;

interface Row {
  id: string;
  type: EventType;
  bytes: number;
  attempts: number;
}

const ok = (status: number | null) => status !== null && status >= 200 && status < 300;

/** Exponential delay with jitter, so retries from one outage don't arrive together. */
export function retryDelay(attempt: number, random: () => number): number {
  const ceiling = Math.min(BASE_DELAY_MS * 2 ** (attempt - 1), MAX_DELAY_MS);
  return Math.round(ceiling * (0.5 + random() * 0.5));
}

/**
 * At-least-once delivery on top of SQLite. Every state change is written before
 * the step that depends on it, so a new instance can resume from storage alone.
 */
export class Relay {
  private readonly sql: Sql;
  private readonly random: () => number;

  constructor(sql: Sql, random: () => number = Math.random) {
    this.sql = sql;
    this.random = random;
    sql.all(`CREATE TABLE IF NOT EXISTS accepted (id TEXT PRIMARY KEY) WITHOUT ROWID`);
    sql.all(`CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, seq INTEGER NOT NULL, type TEXT NOT NULL, bytes INTEGER NOT NULL,
      state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      next_at INTEGER NOT NULL, lease_until INTEGER NOT NULL DEFAULT 0)`);
    // No index on state: a workspace is small, and each change of state would write the index too.
    sql.all(`CREATE TABLE IF NOT EXISTS attempts (
      n INTEGER PRIMARY KEY AUTOINCREMENT, message_id TEXT NOT NULL, type TEXT NOT NULL,
      bytes INTEGER NOT NULL, sent_at INTEGER NOT NULL, status INTEGER, body TEXT NOT NULL,
      duration_ms INTEGER NOT NULL, server_time INTEGER)`);
    sql.all(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  }

  get<T>(key: string): T | null {
    const row = this.sql.all<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, key)[0];
    return row ? (JSON.parse(row.value) as T) : null;
  }

  set(key: string, value: unknown): void {
    this.sql.all(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, key, JSON.stringify(value));
  }

  get config(): RelayConfig {
    return this.get<RelayConfig>("config") ?? DEFAULT_CONFIG;
  }

  /** Changing settings makes every undelivered message due again, with a fresh retry budget. */
  configure(config: RelayConfig, now: number): void {
    this.sql.transaction(() => {
      this.set("config", config);
      this.requeue(now);
    });
  }

  requeue(now: number): void {
    this.sql.all(
      `UPDATE messages SET state = 'pending', attempts = 0, next_at = ? WHERE state IN ('pending', 'attention')`,
      now,
    );
    // A try already on its way still uses the old settings. If it fails, it doesn't count.
    this.sql.all(`UPDATE messages SET attempts = 0 WHERE state = 'in_flight'`);
  }

  /** Stores the messages. The caller may only acknowledge them once this returns. Repeated ids are ignored. */
  accept(messages: Message[], now: number): number {
    return this.sql.transaction(() => {
      let seq = this.sql.all<{ n: number }>(`SELECT COUNT(*) AS n FROM messages`)[0]!.n;
      let added = 0;
      for (const m of messages) {
        if (this.sql.all(`SELECT 1 FROM accepted WHERE id = ?`, m.id).length > 0) continue;
        this.sql.all(`INSERT INTO accepted (id) VALUES (?)`, m.id);
        this.sql.all(
          `INSERT INTO messages (id, seq, type, bytes, state, next_at) VALUES (?, ?, ?, ?, 'pending', ?)`,
          m.id, seq++, m.type, m.bytes, now,
        );
        added++;
      }
      return added;
    });
  }

  private claim(now: number): Row[] {
    const { maxPerSecond, paused, heldTypes } = this.config;
    let limit = paused ? 1 : BATCH;
    if (maxPerSecond !== null) {
      const recent = this.sql.all<{ n: number }>(
        `SELECT COUNT(*) AS n FROM attempts WHERE sent_at + duration_ms > ?`, now - 1000)[0]!.n;
      limit = Math.min(limit, Math.max(0, maxPerSecond - recent));
    }
    if (limit === 0) return [];
    return this.sql.transaction(() => {
      const rows = this.sql.all<Row>(
        `SELECT id, type, bytes, attempts FROM messages
         WHERE ((state = 'pending' AND next_at <= ?) OR (state = 'in_flight' AND lease_until <= ?))
           AND type NOT IN (SELECT value FROM json_each(?))
         ORDER BY next_at, seq LIMIT ?`,
        now, now, JSON.stringify(heldTypes), limit,
      );
      for (const row of rows) {
        this.sql.all(
          `UPDATE messages SET state = 'in_flight', attempts = attempts + 1, lease_until = ? WHERE id = ?`,
          now + LEASE_MS, row.id,
        );
      }
      return rows;
    });
  }

  private settle(row: Row, sentAt: number, result: AttemptResult, now: number): void {
    this.sql.all(
      `INSERT INTO attempts (message_id, type, bytes, sent_at, status, body, duration_ms, server_time)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      row.id, row.type, row.bytes, sentAt, result.status, result.body.slice(0, 300), result.durationMs, result.serverTime,
    );
    if (ok(result.status)) {
      this.sql.all(`UPDATE messages SET state = 'delivered' WHERE id = ?`, row.id);
      return;
    }
    // Read again: the budget may have been renewed while we waited for the answer.
    const attempt = this.sql.all<{ attempts: number }>(`SELECT attempts FROM messages WHERE id = ?`, row.id)[0]?.attempts ?? 0;
    if (attempt >= MAX_ATTEMPTS && !this.config.paused) {
      this.sql.all(`UPDATE messages SET state = 'attention' WHERE id = ?`, row.id);
    } else {
      const delay = this.config.paused ? PROBE_MS : attempt === 0 ? 0 : retryDelay(attempt, this.random);
      this.sql.all(`UPDATE messages SET state = 'pending', next_at = ? WHERE id = ?`, now + delay, row.id);
    }
  }

  /**
   * Sends one batch. `beforeSettle` runs after the destination has answered and
   * before anything is recorded: the worst moment to crash.
   */
  async tick(clock: () => number, send: Send, beforeSettle?: () => void | Promise<void>): Promise<number> {
    const sentAt = clock();
    const config = this.config;
    const rows = this.claim(sentAt);
    if (rows.length === 0) return 0;
    const results = await Promise.all(rows.map((row) => send(row, config)));
    await beforeSettle?.();
    const now = clock();
    this.sql.transaction(() => {
      rows.forEach((row, i) => this.settle(row, sentAt, results[i]!, now));
      if (this.config.paused) {
        if (results.some((r) => ok(r.status))) {
          this.set("config", { ...this.config, paused: false });
          this.requeue(now);
        } else {
          this.sql.all(`UPDATE messages SET next_at = MAX(next_at, ?) WHERE state = 'pending'`, now + PROBE_MS);
        }
      }
    });
    return rows.length;
  }

  /** When the relay next has work, or null if it is idle. Held types never wake it. */
  nextWake(now: number): number | null {
    const { maxPerSecond, heldTypes } = this.config;
    const at = this.sql.all<{ at: number | null }>(
      `SELECT MIN(CASE state WHEN 'pending' THEN next_at ELSE lease_until END) AS at FROM messages
       WHERE state IN ('pending', 'in_flight') AND type NOT IN (SELECT value FROM json_each(?))`,
      JSON.stringify(heldTypes),
    )[0]!.at;
    if (at === null) return null;
    return Math.max(at, now + (maxPerSecond === null ? 20 : 250));
  }

  counts(): Record<MessageState, number> & { accepted: number } {
    const counts = { pending: 0, in_flight: 0, delivered: 0, attention: 0, accepted: 0 };
    for (const row of this.sql.all<{ state: MessageState; n: number }>(
      `SELECT state, COUNT(*) AS n FROM messages GROUP BY state`)) counts[row.state] = row.n;
    counts.accepted = this.sql.all<{ n: number }>(`SELECT COUNT(*) AS n FROM accepted`)[0]!.n;
    return counts;
  }

  /** Accepted, not received by the destination, and no longer tracked as open work. */
  lost(received: Set<string>): string[] {
    return this.sql.all<{ id: string }>(
      `SELECT a.id FROM accepted a LEFT JOIN messages m ON m.id = a.id
       WHERE m.id IS NULL OR m.state = 'delivered'`,
    ).map((r) => r.id).filter((id) => !received.has(id));
  }

  messages(limit: number): { id: string; type: EventType; state: MessageState; attempts: number }[] {
    return this.sql.all<{ id: string; type: EventType; state: MessageState; attempts: number }>(
      `SELECT id, type, state, attempts FROM (SELECT * FROM messages ORDER BY seq DESC LIMIT ?) ORDER BY seq`, limit);
  }

  attempts(limit: number): Attempt[] {
    return this.sql.all<Attempt>(
      `SELECT n, message_id AS messageId, type, bytes, sent_at AS sentAt, status, body,
              duration_ms AS durationMs, server_time AS serverTime
       FROM attempts ORDER BY n DESC LIMIT ?`, limit).reverse();
  }
}
