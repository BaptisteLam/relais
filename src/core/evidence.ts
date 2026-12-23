import { SIGNATURE_TOLERANCE_MS } from "./destination.ts";
import type { Attempt, EventType, RelayConfig } from "./types.ts";

/**
 * What an on-call engineer could read in the relay's own logs, and nothing else.
 * The injected fault and the destination's settings are never part of it.
 */
export interface Evidence {
  timeoutMs: number;
  signatureToleranceS: number;
  heldTypes: EventType[];
  attempts: EvidenceAttempt[];
}

export interface EvidenceAttempt {
  ref: string;
  atMs: number;
  type: EventType;
  kb: number;
  status: number | null;
  durationMs: number;
  /** Destination's Date header minus the relay's own clock. Null when there was no response. */
  clockGapS: number | null;
  body: string;
}

export const MAX_EVIDENCE = 40;

/**
 * Picks the attempts worth reading:
 * - before the change, only successes, because older failures belong to another incident;
 * - after it, the successes too, because "what still works" is half the diagnosis;
 * - the first failures as well as the last, because retries soon fill the end of the log.
 */
export function selectAttempts(attempts: Attempt[], since: number): Attempt[] {
  const passed = (a: Attempt) => a.status !== null && a.status < 300;
  const after = attempts.filter((a) => a.sentAt >= since);
  const failures = after.filter((a) => !passed(a));
  return [
    ...attempts.filter((a) => a.sentAt < since && passed(a)).slice(-4),
    ...after.filter(passed).slice(-14),
    ...failures.slice(0, 10),
    ...failures.slice(10).slice(-12),
  ].sort((a, b) => a.n - b.n);
}

export function buildEvidence(attempts: Attempt[], config: RelayConfig): Evidence {
  const recent = attempts.slice(-MAX_EVIDENCE);
  const start = recent[0]?.sentAt ?? 0;
  return {
    timeoutMs: config.timeoutMs,
    signatureToleranceS: SIGNATURE_TOLERANCE_MS / 1000,
    heldTypes: config.heldTypes,
    attempts: recent.map((a) => ({
      ref: `a${a.n}`,
      atMs: a.sentAt - start,
      type: a.type,
      kb: Math.round(a.bytes / 1024),
      status: a.status,
      durationMs: a.durationMs,
      clockGapS: a.serverTime === null ? null : Math.round((a.serverTime - (a.sentAt + config.clockOffsetMs)) / 1000),
      body: a.body,
    })),
  };
}

export const failed = (a: EvidenceAttempt) => a.status === null || a.status >= 300;

export function failingTypes(evidence: Evidence): EventType[] {
  return [...new Set(evidence.attempts.filter(failed).map((a) => a.type))];
}
