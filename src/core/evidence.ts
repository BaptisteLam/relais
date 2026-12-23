import { SIGNATURE_TOLERANCE_MS } from "./destination.ts";
import type { Attempt } from "./types.ts";

/**
 * What an on-call engineer could read in the relay's own logs, and nothing else.
 * The injected fault and the destination's settings are never part of it.
 */
export interface Evidence {
  timeoutMs: number;
  signatureToleranceS: number;
  heldTypes: string[];
  attempts: EvidenceAttempt[];
}

export interface EvidenceAttempt {
  ref: string;
  atMs: number;
  type: string;
  kb: number;
  status: number | null;
  durationMs: number;
  /** Destination's Date header minus the relay's own clock. Null when there was no response. */
  clockGapS: number | null;
  body: string;
}

export const MAX_EVIDENCE = 40;

/** One line of a delivery log, from the demo or from a real project. */
export type LoggedAttempt = Omit<Attempt, "type" | "messageId"> & { type: string };
interface Reader {
  timeoutMs: number;
  heldTypes: string[];
  clockOffsetMs: number;
  /** When the relay's clock went off. Earlier attempts were signed with the right time. */
  clockOffSince?: number;
}

const QUIET_MS = 60 * 60 * 1000;

/** When the latest run of failures began: walking back from the last one, until an hour without any. */
export function incidentStart(attempts: LoggedAttempt[]): number | null {
  let start: number | null = null;
  for (const a of attempts.toReversed()) {
    if (a.status !== null && a.status >= 200 && a.status < 300) continue;
    if (start !== null && start - a.sentAt > QUIET_MS) break;
    start = a.sentAt;
  }
  return start;
}

/**
 * Picks the attempts worth reading:
 * - before the change, only successes, because older failures belong to another incident;
 * - after it, the successes too, because "what still works" is half the diagnosis;
 * - the first failures as well as the last, because retries soon fill the end of the log.
 */
export function selectAttempts(attempts: LoggedAttempt[], since: number): LoggedAttempt[] {
  const passed = (a: LoggedAttempt) => a.status !== null && a.status < 300;
  const after = attempts.filter((a) => a.sentAt >= since);
  const failures = after.filter((a) => !passed(a));
  return [
    ...attempts.filter((a) => a.sentAt < since && passed(a)).slice(-4),
    ...after.filter(passed).slice(-14),
    ...failures.slice(0, 10),
    ...failures.slice(10).slice(-12),
  ].sort((a, b) => a.n - b.n);
}

export function buildEvidence(attempts: LoggedAttempt[], config: Reader): Evidence {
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
      clockGapS: a.serverTime === null ? null : Math.round((a.serverTime - (a.sentAt + (a.sentAt >= (config.clockOffSince ?? 0) ? config.clockOffsetMs : 0))) / 1000),
      body: a.body,
    })),
  };
}

export const failed = (a: EvidenceAttempt) => a.status === null || a.status >= 300;

/** The relay never reached the destination, as opposed to waiting for an answer that didn't come. */
export const unreachable = (a: EvidenceAttempt) => a.status === null && /^(connection failed|Couldn't connect)/.test(a.body);

export function failingTypes(evidence: Evidence): string[] {
  return [...new Set(evidence.attempts.filter(failed).map((a) => a.type))];
}
