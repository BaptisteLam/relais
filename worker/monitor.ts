import { DurableObject, exports } from "cloudflare:workers";
import { sign } from "../src/core/destination.ts";
import { Outbox, type Deliver } from "../src/core/outbox.ts";
import type { DeliveryRequest } from "../src/core/types.ts";
import { SLOT_MS, Uptime, type Part, type StatusReport } from "../src/core/uptime.ts";
import { durableSql } from "./sql.ts";

const TIMEOUT_MS = 10_000;

/** Checks the service every five minutes, by doing what a customer does: store an event, deliver it, and ask the receiver whether it arrived. */
export class Monitor extends DurableObject<Env> {
  private readonly uptime: Uptime;
  private readonly outbox: Outbox;
  private running: Promise<void> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = durableSql(ctx.storage);
    this.uptime = new Uptime(sql);
    this.outbox = new Outbox(sql);
  }

  /** The first visit to the status page starts the checks. They then go on by themselves. */
  async report(): Promise<StatusReport | null> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.check();
    return this.uptime.report(Date.now());
  }

  override async alarm(): Promise<void> {
    await this.check();
  }

  private check(): Promise<void> {
    return (this.running ??= this.run().finally(() => { this.running = null; }));
  }

  private async run(): Promise<void> {
    // First, so a check that crashes doesn't stop the next ones.
    await this.ctx.storage.setAlarm((Math.floor(Date.now() / SLOT_MS) + 1) * SLOT_MS + 1000);
    const at = Date.now();
    this.uptime.record(at, await Promise.all([
      this.time("accounts", () => this.env.DB.prepare(`SELECT COUNT(*) FROM projects`).first()),
      this.time("delivery", () => this.deliverOne()),
    ]));
  }

  private async time(part: Part, work: () => Promise<unknown>) {
    const start = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([work(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("too slow")), TIMEOUT_MS); })]);
      return { part, ok: true, ms: Date.now() - start };
    } catch (error) {
      console.error("check failed", part, error instanceof Error ? error.message : error);
      return { part, ok: false, ms: Date.now() - start };
    } finally {
      clearTimeout(timer);
    }
  }

  private async deliverOne(): Promise<void> {
    const receiver = exports.Destination.getByName("monitor");
    const now = Date.now();
    this.outbox.setEndpoint("https://monitor.invalid/", now);
    this.outbox.markVerified("https://monitor.invalid/", now);
    const { id } = this.outbox.accept({ id: `chk_${crypto.randomUUID()}`, type: "relais.check", payload: "{}", key: null }, now);
    const send: Deliver = async (event) => {
      const timestamp = Date.now();
      const body: DeliveryRequest = { id: event.id, type: "order.shipped", bytes: 2, path: "/hooks/orders", timestamp, signature: await sign(1, timestamp, event.id), schemaVersion: 1 };
      const response = await receiver.fetch("https://monitor.invalid/", { method: "POST", body: JSON.stringify(body) });
      return { status: response.status, body: await response.text(), durationMs: Date.now() - timestamp, serverTime: null };
    };
    try {
      await this.outbox.tick(() => Date.now(), send);
      if (this.outbox.event(id)?.state !== "delivered") throw new Error("not delivered");
      if (!(await receiver.received()).ids.includes(id)) throw new Error("not received");
    } finally {
      this.outbox.clear();
      await receiver.destroy();
    }
  }
}
