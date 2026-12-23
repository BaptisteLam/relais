import { DurableObject } from "cloudflare:workers";
import { Outbox } from "../src/core/outbox.ts";
import type { EventDetail, ProjectActivity } from "../src/lib/platform-types.ts";
import { deliver } from "./deliver.ts";
import { durableSql } from "./sql.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_STORED_BYTES = 1024 ** 3;

/** One project's events, deliveries and signing secret. The worker checks who is asking before it calls this. */
export class Project extends DurableObject<Env> {
  private readonly outbox: Outbox;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.outbox = new Outbox(durableSql(ctx.storage));
  }

  private get retentionMs(): number {
    return (this.outbox.get<number>("retentionDays") ?? 3) * DAY_MS;
  }

  private async schedule(): Promise<void> {
    const now = Date.now();
    const oldest = this.outbox.oldest();
    const sweep = oldest === null ? null : Math.max(oldest + this.retentionMs, now + HOUR_MS);
    const times = [this.outbox.nextWake(now), sweep].filter((t) => t !== null);
    if (times.length) await this.ctx.storage.setAlarm(Math.min(...times));
  }

  override async alarm(): Promise<void> {
    await this.outbox.tick(() => Date.now(), (event, url, secrets) => deliver(url, event.id, event.payload, secrets));
    this.outbox.sweep(Date.now(), this.retentionMs);
    await this.schedule();
  }

  /** Null when the project has no room left. */
  async accept(event: { id: string; type: string; payload: string; key: string | null }, retentionDays: number): Promise<{ id: string; duplicate: boolean } | null> {
    if (this.ctx.storage.sql.databaseSize > MAX_STORED_BYTES) return null;
    if (this.outbox.get("retentionDays") !== retentionDays) this.outbox.set("retentionDays", retentionDays);
    const accepted = this.outbox.accept(event, Date.now());
    await this.schedule();
    return accepted;
  }

  async setRetention(days: number): Promise<void> {
    this.outbox.set("retentionDays", days);
    await this.schedule();
  }

  activity(query: { state: string | null; before: number | null }): ProjectActivity {
    return {
      endpoint: this.outbox.endpoint,
      counts: this.outbox.counts(),
      board: this.outbox.events({ limit: 200 }).reverse().map(({ id, type, state, attempts }) => ({ id, type, state, attempts })),
      events: this.outbox.events({ ...query, limit: 50 }),
    };
  }

  event(id: string): EventDetail | null {
    return this.outbox.event(id);
  }

  setEndpoint(url: string): void {
    this.outbox.setEndpoint(url, Date.now());
  }

  /** The endpoint proves it expects us by sending back a random code. */
  async verify(): Promise<{ ok: boolean; reason: string }> {
    const { endpoint } = this.outbox;
    if (!endpoint) return { ok: false, reason: "Add an endpoint first." };
    const challenge = crypto.randomUUID();
    const body = JSON.stringify({ type: "relais.verification", timestamp: new Date().toISOString(), data: { challenge } });
    const reply = await deliver(endpoint.url, `ver_${crypto.randomUUID()}`, body, this.outbox.secrets(Date.now()));
    if (reply.status === null) return { ok: false, reason: reply.body };
    if (reply.status < 200 || reply.status >= 300) return { ok: false, reason: `Your endpoint answered ${reply.status} instead of 200.` };
    if (!reply.body.includes(challenge)) return { ok: false, reason: "Your endpoint answered, but without the challenge we sent." };
    if (!this.outbox.markVerified(endpoint.url, Date.now())) return { ok: false, reason: "The endpoint changed while we were checking it. Try again." };
    await this.schedule();
    return { ok: true, reason: "" };
  }

  secret(): string {
    return this.outbox.secrets(Date.now())[0]!;
  }

  rotate(): string {
    return this.outbox.rotateSecret(Date.now());
  }

  async replay(id: string): Promise<boolean> {
    const done = this.outbox.replay(id, Date.now());
    if (done) await this.schedule();
    return done;
  }

  async replayAll(): Promise<number> {
    const count = this.outbox.replayAll(Date.now());
    if (count) await this.schedule();
    return count;
  }

  async destroy(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
