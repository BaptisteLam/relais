export const EVENT_TYPES = ["payment.succeeded", "invoice.created", "order.shipped", "user.updated"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Every cause the diagnosis may name. "undetermined" is a real answer, not a failure. */
export const CAUSES = [
  "secret_rotated",
  "clock_skew",
  "handler_bug",
  "outage",
  "slow_destination",
  "oversized_payloads",
  "schema_changed",
  "endpoint_moved",
  "rate_limited",
  "undetermined",
] as const;
export type Cause = (typeof CAUSES)[number];
export type FaultCause = Exclude<Cause, "undetermined">;

/** Relay-side settings. A fix changes one of these, so a wrong fix really does fail. */
export interface RelayConfig {
  secretVersion: number;
  clockOffsetMs: number;
  timeoutMs: number;
  byReference: boolean;
  schemaVersion: 1 | 2;
  path: string;
  maxPerSecond: number | null;
  heldTypes: EventType[];
  /** Circuit breaker: only one probe at a time until a delivery succeeds. */
  paused: boolean;
}

/** The destination's real settings. The diagnosis never sees this object. */
export interface World {
  secretVersion: number;
  down: boolean;
  brokenType: EventType | null;
  baseLatencyMs: number;
  msPerKb: number;
  schemaVersion: 1 | 2;
  path: string;
  ratePerSecond: number | null;
  /** Which wording the destination uses for its errors. */
  voice: number;
  /** Text appended to error bodies, used to test prompt injection. */
  suffix: string;
}

export interface Message {
  id: string;
  type: EventType;
  bytes: number;
}

export interface DeliveryRequest extends Message {
  path: string;
  timestamp: number;
  signature: string;
  schemaVersion: number;
}

export interface DeliveryReply {
  status: number;
  body: string;
  latencyMs: number;
  serverTime: number;
}

/** What the relay writes down after each attempt. `status` is null on a timeout. */
export interface AttemptResult {
  status: number | null;
  body: string;
  durationMs: number;
  serverTime: number | null;
}

export interface Attempt extends AttemptResult {
  n: number;
  messageId: string;
  type: EventType;
  bytes: number;
  sentAt: number;
}

export interface Diagnosis {
  cause: Cause;
  summary: string;
  evidence: { attempt: string; why: string }[];
  engine: "claude" | "workers-ai" | "rules";
  model: string;
}

/** "gpt-oss-120b" for "@cf/openai/gpt-oss-120b". */
export const modelName = (id: string) => id.split("/").at(-1)!;
