import type { Sql } from "./relay.ts";
import { sameAction, type Action } from "./remedies.ts";

export interface Proposal {
  id: string;
  action: Action;
  reason: string;
  source: "diagnosis" | "agent";
  /** The engine, or the name of the access token the agent used. */
  author: string;
  state: "open" | "applied" | "dismissed";
  createdAt: number;
  decidedAt: number | null;
  decidedBy: string | null;
}
const MAX_OPEN = 10;
const KEPT = 20;

/** Suggested changes. Nothing here changes a setting: `decide` only records a person's answer, once. */
export class Proposals {
  private readonly sql: Sql;

  constructor(sql: Sql) {
    this.sql = sql;
    sql.all(`CREATE TABLE IF NOT EXISTS proposals (
      n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, action TEXT NOT NULL, reason TEXT NOT NULL,
      source TEXT NOT NULL, author TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL,
      decided_at INTEGER, decided_by TEXT)`);
  }

  list(): Proposal[] {
    return this.sql.all<Omit<Proposal, "action"> & { action: string }>(
      `SELECT id, action, reason, source, author, state, created_at AS createdAt, decided_at AS decidedAt, decided_by AS decidedBy
       FROM proposals ORDER BY n DESC LIMIT ?`, KEPT + MAX_OPEN).map((row) => ({ ...row, action: JSON.parse(row.action) as Action }));
  }

  /** Returns the open proposal when the same change is already suggested, and null when ten are waiting. */
  create(proposal: Pick<Proposal, "action" | "reason" | "source" | "author">, now: number): Proposal | null {
    const open = this.list().filter((p) => p.state === "open");
    const same = open.find((p) => sameAction(p.action, proposal.action));
    if (same) return same;
    if (open.length >= MAX_OPEN) return null;
    const id = crypto.randomUUID();
    this.sql.all(`INSERT INTO proposals (id, action, reason, source, author, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      id, JSON.stringify(proposal.action), proposal.reason, proposal.source, proposal.author, now);
    this.sql.all(`DELETE FROM proposals WHERE state != 'open' AND n NOT IN (SELECT n FROM proposals WHERE state != 'open' ORDER BY n DESC LIMIT ?)`, KEPT);
    return this.list().find((p) => p.id === id)!;
  }

  /** A new diagnosis replaces what the previous one suggested. */
  withdrawDiagnosis(): void {
    this.sql.all(`DELETE FROM proposals WHERE state = 'open' AND source = 'diagnosis'`);
  }

  /** Null when it is missing or already decided. */
  decide(id: string, state: "applied" | "dismissed", by: string, now: number): Action | null {
    const row = this.sql.all<{ action: string }>(
      `UPDATE proposals SET state = ?, decided_at = ?, decided_by = ? WHERE id = ? AND state = 'open' RETURNING action`, state, now, by, id)[0];
    return row ? (JSON.parse(row.action) as Action) : null;
  }
}
