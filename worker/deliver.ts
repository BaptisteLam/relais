import { signatureHeaders } from "../src/core/signature.ts";
import type { AttemptResult } from "../src/core/types.ts";

const TIMEOUT_MS = 10_000;
const MAX_REPLY_BYTES = 2048;

/** Reads the start of the reply and hangs up, so an endpoint can't make us download without end. */
async function readStart(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  while (size < MAX_REPLY_BYTES) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value.subarray(0, MAX_REPLY_BYTES - size), { stream: true });
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  return text;
}

export async function deliver(url: string, id: string, body: string, secrets: string[]): Promise<AttemptResult> {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method: "POST",
      // A redirect is recorded as a failure: following it could lead somewhere that was never verified.
      redirect: "manual",
      headers: { "content-type": "application/json", "user-agent": "Relais/1.0", ...(await signatureHeaders(id, body, secrets, started)) },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const date = Date.parse(response.headers.get("date") ?? "");
    const text = await readStart(response);
    return { status: response.status, body: text, durationMs: Date.now() - started, serverTime: Number.isNaN(date) ? null : date };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return {
      status: null,
      body: timedOut ? `No answer within ${TIMEOUT_MS / 1000} seconds.` : "Couldn't connect to the endpoint.",
      durationMs: Date.now() - started,
      serverTime: null,
    };
  }
}
