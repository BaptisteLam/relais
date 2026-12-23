import { DatabaseSync } from "node:sqlite";
import type { Sql } from "../src/core/relay.ts";

export function memorySql(): Sql {
  const db = new DatabaseSync(":memory:");
  return {
    all: <T>(query: string, ...params: (string | number | null)[]) => db.prepare(query).all(...params) as T[],
    transaction(run) {
      db.exec("BEGIN");
      try {
        const value = run();
        db.exec("COMMIT");
        return value;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
