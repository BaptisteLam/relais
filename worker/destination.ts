import { DurableObject } from "cloudflare:workers";
import { answer, HEALTHY_WORLD } from "../src/core/destination.ts";
import type { DeliveryRequest, World } from "../src/core/types.ts";

/**
 * The shop receiving the webhooks. It is a separate object with its own storage,
 * so its list of received ids is independent evidence of what really arrived.
 */
export class Destination extends DurableObject<Env> {
  private hits: number[] = [];

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, times INTEGER NOT NULL)`);
  }

  private get world(): World {
    return this.ctx.storage.kv.get<World>("world") ?? HEALTHY_WORLD;
  }

  setWorld(world: World): void {
    this.ctx.storage.kv.put("world", world);
  }

  getWorld(): World {
    return this.world;
  }

  received(): { ids: string[]; duplicates: number } {
    const rows = this.ctx.storage.sql.exec<{ id: string; times: number }>(`SELECT id, times FROM receipts`).toArray();
    return { ids: rows.map((r) => r.id), duplicates: rows.reduce((n, r) => n + r.times - 1, 0) };
  }

  async destroy(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  override async fetch(request: Request): Promise<Response> {
    const now = Date.now();
    const delivery = (await request.json()) as DeliveryRequest;
    this.hits = this.hits.filter((t) => t > now - 1000);
    this.hits.push(now);
    const reply = await answer(this.world, delivery, now, this.hits.length);
    await new Promise((resolve) => setTimeout(resolve, reply.latencyMs));
    if (reply.status === 200) {
      this.ctx.storage.sql.exec(
        `INSERT INTO receipts (id, times) VALUES (?, 1) ON CONFLICT (id) DO UPDATE SET times = times + 1`,
        delivery.id,
      );
    }
    return new Response(reply.body, { status: reply.status, headers: { "x-server-time": String(reply.serverTime) } });
  }
}
