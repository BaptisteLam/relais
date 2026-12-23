import { DEFAULT_CONFIG, HEALTHY_WORLD } from "./destination.ts";
import type { Cause, EventType, FaultCause, RelayConfig, World } from "./types.ts";

export interface CauseInfo {
  label: string;
  /** What the visitor does to the system. */
  action: string;
  /** What the relay does if a human approves the fix. */
  fix: string;
  description: string;
}

export const CAUSE_INFO: Record<Cause, CauseInfo> = {
  secret_rotated: {
    label: "Signing secret rotated",
    action: "Rotate the secret",
    fix: "Fetch the current signing secret",
    description: "The destination now checks signatures with a new secret; the relay still signs with the old one.",
  },
  clock_skew: {
    label: "Relay clock drifted",
    action: "Drift the clock",
    fix: "Resync the relay clock",
    description: "The relay's clock is minutes off, so the destination treats its signatures as expired.",
  },
  handler_bug: {
    label: "Bug on one event type",
    action: "Break one event type",
    fix: "Hold that event type",
    description: "The destination crashes on one event type and handles the others correctly.",
  },
  outage: {
    label: "Destination down",
    action: "Take it down",
    fix: "Pause, probe, resume on recovery",
    description: "The destination fails for every event type.",
  },
  slow_destination: {
    label: "Destination too slow",
    action: "Slow everything",
    fix: "Raise the timeout",
    description: "The destination answers slowly whatever the payload size.",
  },
  oversized_payloads: {
    label: "Large payloads time out",
    action: "Choke large payloads",
    fix: "Send payloads by reference",
    description: "Processing time grows with payload size, so only large events exceed the timeout.",
  },
  schema_changed: {
    label: "Payload format changed",
    action: "Change the format",
    fix: "Switch to payload v2",
    description: "The destination expects a different payload format.",
  },
  endpoint_moved: {
    label: "Endpoint moved",
    action: "Move the endpoint",
    fix: "Update the endpoint address",
    description: "The destination no longer accepts webhooks at the configured address.",
  },
  rate_limited: {
    label: "Rate limited",
    action: "Limit the rate",
    fix: "Send at most 8 per second",
    description: "The destination rejects requests above a number per second.",
  },
  undetermined: {
    label: "Undetermined",
    action: "",
    fix: "No fix: collect more attempts",
    description: "The attempts are compatible with more than one cause, or there are too few of them.",
  },
};

export function applyFault(
  cause: FaultCause,
  random: () => number,
  brokenType: EventType = "invoice.created",
): { world: World; config: RelayConfig } {
  const world: World = { ...HEALTHY_WORLD, voice: Math.floor(random() * 6) };
  const config: RelayConfig = { ...DEFAULT_CONFIG, heldTypes: [] };
  switch (cause) {
    case "secret_rotated":
      world.secretVersion = 2;
      break;
    case "clock_skew":
      config.clockOffsetMs = (random() < 0.5 ? -1 : 1) * Math.round(360_000 + random() * 540_000);
      break;
    case "handler_bug":
      world.brokenType = brokenType;
      break;
    case "outage":
      world.down = true;
      break;
    case "slow_destination":
      world.baseLatencyMs = 1500;
      break;
    case "oversized_payloads":
      world.msPerKb = 60;
      break;
    case "schema_changed":
      world.schemaVersion = 2;
      break;
    case "endpoint_moved":
      world.path = "/v2/webhooks";
      break;
    case "rate_limited":
      world.ratePerSecond = 10;
      break;
  }
  return { world, config };
}

/**
 * The closed list of fixes. The model names a cause; this function, not the
 * model, decides what changes. Unknown or undetermined causes change nothing.
 */
export function applyFix(cause: Cause, config: RelayConfig, world: World, failingTypes: EventType[]): RelayConfig {
  switch (cause) {
    case "secret_rotated":
      return { ...config, secretVersion: world.secretVersion };
    case "clock_skew":
      return { ...config, clockOffsetMs: 0 };
    case "handler_bug":
      return { ...config, heldTypes: failingTypes };
    case "outage":
      return { ...config, paused: true };
    case "slow_destination":
      return { ...config, timeoutMs: 3000 };
    case "oversized_payloads":
      return { ...config, byReference: true };
    case "schema_changed":
      return { ...config, schemaVersion: world.schemaVersion };
    case "endpoint_moved":
      return { ...config, path: world.path };
    case "rate_limited":
      return { ...config, maxPerSecond: 8 };
    case "undetermined":
      return config;
  }
}
