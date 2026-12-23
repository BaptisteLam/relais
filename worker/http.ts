import type { z } from "zod";

export const fail = (status: number, error: string, headers?: HeadersInit) => Response.json({ error }, { status, headers });
export const notFound = () => fail(404, "Not found.");

export async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T | null> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

/** Null when the body is larger than the limit. Counts bytes as they arrive: the length header can be missing or wrong. */
export async function readCapped(request: Request, limit: number): Promise<string | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (!request.body) return "";
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return new Blob(chunks as BlobPart[]).text();
}
