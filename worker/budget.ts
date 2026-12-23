import { DurableObject } from "cloudflare:workers";

/** One shared counter that caps how many model calls the public demo makes per day. */
export class Budget extends DurableObject<Env> {
  take(limit: number): boolean {
    const day = new Date().toISOString().slice(0, 10);
    const saved = this.ctx.storage.kv.get<{ day: string; used: number }>("usage");
    const used = saved?.day === day ? saved.used : 0;
    if (used >= limit) return false;
    this.ctx.storage.kv.put("usage", { day, used: used + 1 });
    return true;
  }
}
