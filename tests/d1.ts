import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

type Value = string | number | null;

/** The part of D1 the app uses, on node:sqlite, with the real migrations applied. */
export function memoryD1(): D1Database & { dump(): string } {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), "utf8"));
  const prepare = (query: string, params: Value[] = []) => ({
    bind: (...values: Value[]) => prepare(query, values),
    first: async (column?: string) => {
      const row = db.prepare(query).get(...params) as Record<string, unknown> | undefined;
      return row ? (column ? row[column] : row) : null;
    },
    all: async () => ({ results: db.prepare(query).all(...params) }),
    run: async () => { db.prepare(query).run(...params); },
  });
  const dump = () => {
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[];
    return JSON.stringify(tables.map((t) => db.prepare(`SELECT * FROM ${t.name}`).all()));
  };
  return {
    prepare, dump,
    batch: async (statements: { run(): Promise<void> }[]) => { for (const s of statements) await s.run(); },
  } as unknown as D1Database & { dump(): string };
}
