import type { Sql } from "../src/core/relay.ts";

export const durableSql = (storage: DurableObjectStorage): Sql => ({
  all: <T>(query: string, ...params: (string | number | null)[]) =>
    storage.sql.exec(query, ...params).toArray() as T[],
  transaction: (run) => storage.transactionSync(run),
});
