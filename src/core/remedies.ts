import { z } from "zod";
import { failed, type Evidence } from "./evidence.ts";
import type { Cause } from "./types.ts";

export const EVENT_TYPE = /^[\w.-]{1,100}$/;
export const DEFAULT_TIMEOUT_MS = 10_000;
export const LONG_TIMEOUT_MS = 25_000;
const SUGGESTED_RATE = 5;

/**
 * Everything Relais can change on a project. A diagnosis or an agent picks from this list; a person applies it.
 * A new endpoint address is deliberately absent: a hostile reply could talk an agent into sending events elsewhere.
 */
export const ActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pause") }).describe("Pause deliveries, try one event a minute, resume alone when one succeeds."),
  z.object({ kind: z.literal("hold"), type: z.string().regex(EVENT_TYPE) }).describe("Keep one event type waiting while the others are delivered."),
  z.object({ kind: z.literal("rate"), perSecond: z.int().min(1).max(20) }).describe("Send at most this many events a second."),
  z.object({ kind: z.literal("timeout") }).describe("Wait 25 seconds for an answer instead of 10."),
  z.object({ kind: z.literal("resend") }).describe("Send the set-aside events again. Only useful once the endpoint is fixed."),
]);
export type Action = z.infer<typeof ActionSchema>;

export interface Controls {
  paused: boolean;
  held: string[];
  perSecond: number | null;
  timeoutMs: number;
}
export const NO_CONTROLS: Controls = { paused: false, held: [], perSecond: null, timeoutMs: DEFAULT_TIMEOUT_MS };

export function withAction(controls: Controls, action: Action): Controls {
  switch (action.kind) {
    case "pause": return { ...controls, paused: true };
    case "hold": return { ...controls, held: [...new Set([...controls.held, action.type])] };
    case "rate": return { ...controls, perSecond: action.perSecond };
    case "timeout": return { ...controls, timeoutMs: LONG_TIMEOUT_MS };
    case "resend": return controls;
  }
}

export function withoutAction(controls: Controls, action: Action): Controls {
  switch (action.kind) {
    case "pause": return { ...controls, paused: false };
    case "hold": return { ...controls, held: controls.held.filter((t) => t !== action.type) };
    case "rate": return { ...controls, perSecond: null };
    case "timeout": return { ...controls, timeoutMs: DEFAULT_TIMEOUT_MS };
    case "resend": return controls;
  }
}

/** The settings in force, as the actions that would set them. */
export function activeActions(controls: Controls): Action[] {
  return [
    ...(controls.paused ? [{ kind: "pause" } as const] : []),
    ...controls.held.map((type) => ({ kind: "hold", type }) as const),
    ...(controls.perSecond ? [{ kind: "rate", perSecond: controls.perSecond } as const] : []),
    ...(controls.timeoutMs === LONG_TIMEOUT_MS ? [{ kind: "timeout" } as const] : []),
  ];
}
export const sameAction = (a: Action, b: Action) => JSON.stringify(ActionSchema.parse(a)) === JSON.stringify(ActionSchema.parse(b));

export function describeAction(action: Action): { title: string; effect: string } {
  switch (action.kind) {
    case "pause": return { title: "Pause deliveries", effect: "Relais tries one event a minute and resumes by itself when one succeeds. Waiting events keep all their retries." };
    case "hold": return { title: `Hold ${action.type} events`, effect: "They wait, without being lost, until you release them. Other types are delivered." };
    case "rate": return { title: `Send at most ${action.perSecond} event${action.perSecond === 1 ? "" : "s"} a second`, effect: "Events queue instead of being refused by your endpoint." };
    case "timeout": return { title: "Wait 25 seconds for an answer", effect: "Instead of 10. Slow answers stop counting as failures." };
    case "resend": return { title: "Send set-aside events again", effect: "Each one gets a new day of retries." };
  }
}

/** What each cause means on a real project, and what to do in the customer's own app. */
export const CAUSE_ADVICE: Record<Cause, { label: string; advice: string }> = {
  secret_rotated: { label: "Signing secret out of date", advice: "Copy the signing secret from this project's settings into your app. After a replacement, the old one works for 24 hours only." },
  clock_skew: { label: "Clocks disagree", advice: "Set your server's clock with NTP. Signatures are refused when the two clocks are more than a few minutes apart." },
  handler_bug: { label: "Bug on one event type", advice: "Look in your app's logs for the error on this event type. Hold it meanwhile, then release it once fixed." },
  outage: { label: "Endpoint down", advice: "Check that your app is running and reachable. A pause stops events from using up their retries meanwhile." },
  slow_destination: { label: "Endpoint too slow", advice: "Answer 200 first and do the work afterwards. A longer wait helps until then." },
  oversized_payloads: { label: "Large events time out", advice: "Answer 200 first and process large events afterwards. A longer wait helps until then." },
  schema_changed: { label: "Event format refused", advice: "Your app refuses the events' content. Compare what it validates with what you send to Relais." },
  endpoint_moved: { label: "Endpoint moved", advice: "Set the new address in this project's settings. For your safety, nobody can suggest an address here." },
  rate_limited: { label: "Rate limited", advice: "Your endpoint refuses events above a certain rate. Raise its limit, or slow Relais down." },
  undetermined: { label: "Undetermined", advice: "The attempts fit more than one cause. Read your app's logs, or try again after more attempts." },
};

/** The setting that helps with a cause, or null when only the customer's app can fix it. */
export function remedyFor(cause: Cause, evidence: Evidence): Action | null {
  switch (cause) {
    case "outage": return { kind: "pause" };
    case "rate_limited": return { kind: "rate", perSecond: SUGGESTED_RATE };
    case "slow_destination":
    case "oversized_payloads": return { kind: "timeout" };
    case "handler_bug": {
      const tally = new Map<string, number>();
      for (const a of evidence.attempts.filter(failed)) tally.set(a.type, (tally.get(a.type) ?? 0) + 1);
      const worst = [...tally].sort((a, b) => b[1] - a[1])[0];
      return worst ? { kind: "hold", type: worst[0] } : null;
    }
    default: return null;
  }
}
