import type { Sql } from "../src/core/relay.ts";

/** `wrote` hears how many rows each statement wrote: Cloudflare limits and bills them. */
export const durableSql = (storage: DurableObjectStorage, wrote?: (rows: number) => void): Sql => ({
  all: <T>(query: string, ...params: (string | number | null)[]) => {
    const cursor = storage.sql.exec(query, ...params);
    const rows = cursor.toArray() as T[];
    wrote?.(cursor.rowsWritten);
    return rows;
  },
  transaction: (run) => storage.transactionSync(run),
});
