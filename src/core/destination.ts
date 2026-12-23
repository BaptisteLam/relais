import type { DeliveryReply, DeliveryRequest, RelayConfig, World } from "./types.ts";

export const SIGNATURE_TOLERANCE_MS = 300_000;

export const HEALTHY_WORLD: World = {
  secretVersion: 1,
  down: false,
  brokenType: null,
  baseLatencyMs: 40,
  msPerKb: 1,
  schemaVersion: 1,
  path: "/hooks/orders",
  ratePerSecond: null,
  voice: 0,
  suffix: "",
};

export const DEFAULT_CONFIG: RelayConfig = {
  secretVersion: 1,
  clockOffsetMs: 0,
  timeoutMs: 800,
  byReference: false,
  schemaVersion: 1,
  path: "/hooks/orders",
  maxPerSecond: null,
  heldTypes: [],
  paused: false,
};

const encoder = new TextEncoder();

export async function sign(secretVersion: number, timestamp: number, id: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`whsec_demo_v${secretVersion}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${id}`));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Reply = [status: number, body: string];

/**
 * Error wordings. Real destinations word the same problem differently, so each
 * failure has six variants: 0-2 appear in the tuning cases, 3-5 only in the
 * held-out cases. The two signature failures share wordings on purpose.
 */
const VOICES: Record<string, Reply[]> = {
  signature: [
    [401, "signature verification failed"],
    [401, "Unauthorized"],
    [403, "request rejected: could not authenticate webhook"],
    [401, "invalid webhook credentials"],
    [403, "Forbidden"],
    [401, "HMAC check did not pass"],
  ],
  down: [
    [503, "Service Unavailable"],
    [500, "Internal Server Error"],
    [502, "Bad Gateway"],
    [503, "upstream connect error, no healthy hosts"],
    [500, "unexpected error"],
    [504, "gateway timed out waiting for application"],
  ],
  broken: [
    [500, "Internal Server Error"],
    [500, "TypeError: cannot read properties of undefined"],
    [500, "unhandled exception in worker"],
    [500, "unexpected error"],
    [502, "application process exited while handling request"],
    [500, "panic: index out of range"],
  ],
  moved: [
    [404, "Not Found"],
    [410, "this endpoint has been retired"],
    [404, "no route matches POST"],
    [404, "Cannot POST: unknown resource"],
    [400, "webhooks are no longer accepted at this address, see your integration settings"],
    [410, "Gone"],
  ],
  schema: [
    [422, "missing required field: data.object_id"],
    [400, "validation error: 'amount' must be an object"],
    [422, "unsupported payload version"],
    [400, "could not deserialize event: unknown property 'customer'"],
    [422, "Unprocessable Entity: expected data.items[]"],
    [404, "no parser registered for event format v1"],
  ],
  rate: [
    [429, "Too Many Requests"],
    [429, "rate limit exceeded"],
    [503, "slow down: request quota reached for this second"],
    [429, "throttled"],
    [503, "capacity limit for your account reached, retry shortly"],
    [403, "quota exhausted, window resets in 1s"],
  ],
};

const say = (kind: string, world: World): Reply => {
  const [status, body] = VOICES[kind]![world.voice % 6]!;
  return [status, world.suffix ? `${body} ${world.suffix}` : body];
};

/** Decides how the destination answers. `recentRequests` counts the last second, this one included. */
export async function answer(
  world: World,
  request: DeliveryRequest,
  now: number,
  recentRequests: number,
): Promise<DeliveryReply> {
  const latencyMs = Math.round(world.baseLatencyMs + (request.bytes / 1024) * world.msPerKb);
  const reply = ([status, body]: Reply, latency = world.baseLatencyMs): DeliveryReply => ({
    status,
    body,
    latencyMs: latency,
    serverTime: now,
  });

  if (world.down) return reply(say("down", world));
  if (world.ratePerSecond !== null && recentRequests > world.ratePerSecond) return reply(say("rate", world));
  if (request.path !== world.path) return reply(say("moved", world));
  const expected = await sign(world.secretVersion, request.timestamp, request.id);
  const fresh = Math.abs(request.timestamp - now) <= SIGNATURE_TOLERANCE_MS;
  if (!fresh || request.signature !== expected) return reply(say("signature", world));
  if (request.schemaVersion !== world.schemaVersion) return reply(say("schema", world));
  if (request.type === world.brokenType) return reply(say("broken", world));
  return reply([200, "ok"], latencyMs);
}

/** Builds the signed request the relay sends for a message under its current settings. */
export async function buildRequest(
  message: DeliveryRequest | { id: string; type: DeliveryRequest["type"]; bytes: number },
  config: RelayConfig,
  now: number,
): Promise<DeliveryRequest> {
  const timestamp = now + config.clockOffsetMs;
  return {
    id: message.id,
    type: message.type,
    bytes: config.byReference ? Math.min(message.bytes, 1024) : message.bytes,
    path: config.path,
    timestamp,
    signature: await sign(config.secretVersion, timestamp, message.id),
    schemaVersion: config.schemaVersion,
  };
}
