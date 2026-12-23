import type { Sql } from "./relay.ts";

export const SLOT_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
const SLOTS_PER_DAY = DAY_MS / SLOT_MS;
export const DAYS = 30;
export const PARTS = ["accounts", "delivery"] as const;
export type Part = (typeof PARTS)[number];

export interface CheckResult { part: Part; ok: boolean; ms: number }
export interface PartReport {
  part: Part;
  /** The latest check. */
  ok: boolean;
  ms: number;
  /** Share of expected checks that passed. A check that never ran counts as a failure. */
  uptime: number;
  passed: number;
  expected: number;
  /** Oldest first, `DAYS` long. Null before the first measurement. */
  days: ({ day: number; passed: number; expected: number } | null)[];
}
export interface StatusReport { since: number; checkedAt: number; now: number; parts: PartReport[] }

const slotOf = (at: number) => Math.floor(at / SLOT_MS);

/** One row per part and day, plus the latest check. What was expected comes from the clock, so a silent monitor can't look healthy. */
export class Uptime {
  private readonly sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    sql.all(`CREATE TABLE IF NOT EXISTS days (part TEXT NOT NULL, day INTEGER NOT NULL, passed INTEGER NOT NULL, PRIMARY KEY (part, day))`);
    sql.all(`CREATE TABLE IF NOT EXISTS latest (part TEXT PRIMARY KEY, first_slot INTEGER NOT NULL, slot INTEGER NOT NULL, at INTEGER NOT NULL, ok INTEGER NOT NULL, ms INTEGER NOT NULL)`);
  }

  get lastSlot(): number | null {
    return this.sql.all<{ slot: number | null }>(`SELECT MIN(slot) AS slot FROM latest`)[0]!.slot;
  }

  /** A second check in the same five minutes is ignored, so nobody can improve the score by checking more often. */
  record(at: number, results: CheckResult[]): void {
    const slot = slotOf(at);
    const day = Math.floor(at / DAY_MS);
    this.sql.transaction(() => {
      for (const { part, ok, ms } of results) {
        const done = this.sql.all<{ slot: number }>(`SELECT slot FROM latest WHERE part = ?`, part)[0];
        if (done && done.slot >= slot) continue;
        this.sql.all(`INSERT INTO latest (part, first_slot, slot, at, ok, ms) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (part) DO UPDATE SET slot = excluded.slot, at = excluded.at, ok = excluded.ok, ms = excluded.ms`, part, slot, slot, at, ok ? 1 : 0, ms);
        this.sql.all(`INSERT INTO days (part, day, passed) VALUES (?, ?, ?) ON CONFLICT (part, day) DO UPDATE SET passed = passed + excluded.passed`, part, day, ok ? 1 : 0);
      }
      this.sql.all(`DELETE FROM days WHERE day <= ?`, day - DAYS);
    });
  }

  report(now: number): StatusReport | null {
    const today = Math.floor(now / DAY_MS);
    const latest = this.sql.all<{ part: Part; first_slot: number; slot: number; at: number; ok: number; ms: number }>(`SELECT * FROM latest`);
    if (latest.length === 0) return null;
    const parts = PARTS.flatMap((part): PartReport[] => {
      const last = latest.find((l) => l.part === part);
      if (!last) return [];
      const passedOn = new Map(this.sql.all<{ day: number; passed: number }>(`SELECT day, passed FROM days WHERE part = ?`, part).map((d) => [d.day, d.passed]));
      // The current five minutes only count once they have been checked.
      const lastDue = Math.max(last.slot, slotOf(now) - 1);
      const days = Array.from({ length: DAYS }, (_, i) => {
        const day = today - DAYS + 1 + i;
        const from = Math.max(last.first_slot, day * SLOTS_PER_DAY);
        const expected = Math.min(lastDue, (day + 1) * SLOTS_PER_DAY - 1) - from + 1;
        return expected > 0 ? { day: day * DAY_MS, passed: Math.min(expected, passedOn.get(day) ?? 0), expected } : null;
      });
      const passed = days.reduce((n, d) => n + (d?.passed ?? 0), 0);
      const expected = days.reduce((n, d) => n + (d?.expected ?? 0), 0);
      return [{ part, ok: last.ok === 1, ms: last.ms, passed, expected, uptime: expected ? passed / expected : 0, days }];
    });
    return { since: Math.min(...latest.map((l) => l.first_slot)) * SLOT_MS, checkedAt: Math.min(...latest.map((l) => l.at)), now, parts };
  }
}
