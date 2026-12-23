import { DurableObject } from "cloudflare:workers";

/** One shared counter per provider, reset at midnight UTC like Cloudflare's free allowance. */
export class Budget extends DurableObject<Env> {
  private used(day: string): number {
    const saved = this.ctx.storage.kv.get<{ day: string; used: number }>("usage");
    return saved?.day === day ? saved.used : 0;
  }

  /** Sets `amount` aside, or returns null when that would pass `limit`. The day is needed to correct it later. */
  take(limit: number, amount = 1): string | null {
    const day = new Date().toISOString().slice(0, 10);
    const used = this.used(day) + amount;
    if (used > limit) return null;
    this.ctx.storage.kv.put("usage", { day, used });
    return day;
  }

  /** Counts what was really used, even past a limit. */
  add(amount: number): void {
    const day = new Date().toISOString().slice(0, 10);
    this.ctx.storage.kv.put("usage", { day, used: this.used(day) + amount });
  }

  hasRoom(limit: number): boolean {
    return this.used(new Date().toISOString().slice(0, 10)) < limit;
  }

  /** Replaces an amount set aside with the real one. Does nothing if the day has changed. */
  settle(day: string, taken: number, real: number): void {
    const saved = this.ctx.storage.kv.get<{ day: string; used: number }>("usage");
    if (saved?.day === day) this.ctx.storage.kv.put("usage", { day, used: Math.max(0, saved.used - taken + real) });
  }
}
