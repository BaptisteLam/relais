import { failed, unreachable, type Evidence } from "./evidence.ts";
import type { Cause, Diagnosis } from "./types.ts";

const SMALL_KB = 8;

/**
 * The baseline the model has to beat: the checks an engineer would script from
 * status codes, sizes and clocks, without reading the error text.
 */
export function diagnoseWithRules(evidence: Evidence): Diagnosis {
  const failures = evidence.attempts.filter(failed);
  const successes = evidence.attempts.filter((a) => !failed(a));
  const done = (cause: Cause, summary: string, refs = failures.slice(0, 3)): Diagnosis => ({
    cause,
    summary,
    evidence: refs.map((a) => ({
      attempt: a.ref,
      why: unreachable(a) ? "no connection" : a.status === null ? `timed out after ${a.durationMs} ms, ${a.kb} KB` : `returned ${a.status}`,
    })),
    engine: "rules",
    model: "rules-v1",
  });

  if (failures.length < 3) return done("undetermined", "Fewer than three failures: not enough to name a cause.");

  const tally = new Map<string, number>();
  for (const f of failures) tally.set(String(f.status), (tally.get(String(f.status)) ?? 0) + 1);
  const status = [...tally].sort((a, b) => b[1] - a[1])[0]![0];
  const matching = failures.filter((f) => String(f.status) === status);

  if (status === "null") {
    if (matching.every(unreachable)) return done("outage", "The relay can't connect to the destination.", matching.slice(0, 3));
    // Only successes since the trouble started count: large payloads passed before it.
    const since = Math.min(...matching.map((f) => f.atMs));
    const passing = successes.filter((s) => s.atMs >= since).map((s) => s.kb);
    const smallestFailure = Math.min(...matching.map((f) => f.kb));
    if (passing.length > 0 && smallestFailure > Math.max(...passing)) {
      return done("oversized_payloads", `Only payloads of ${smallestFailure} KB or more time out.`, matching.slice(0, 3));
    }
    return smallestFailure <= SMALL_KB
      ? done("slow_destination", `Even ${smallestFailure} KB payloads time out.`, matching.slice(0, 3))
      : done("undetermined", "Only large payloads were sent, so size and slowness can't be told apart.");
  }
  if (status === "401" || status === "403") {
    const gaps = matching.flatMap((f) => (f.clockGapS === null ? [] : [Math.abs(f.clockGapS)]));
    if (gaps.length === 0) return done("undetermined", "Authentication fails, but no response carries a clock to compare.");
    return Math.max(...gaps) > evidence.signatureToleranceS
      ? done("clock_skew", `Clocks differ by ${Math.max(...gaps)} s, beyond the tolerance.`, matching.slice(0, 3))
      : done("secret_rotated", "Signatures are rejected although the clocks agree.", matching.slice(0, 3));
  }
  if (status === "429") return done("rate_limited", "The destination returns 429.", matching.slice(0, 3));
  if (status === "404" || status === "410") return done("endpoint_moved", `The endpoint returns ${status}.`, matching.slice(0, 3));
  if (status === "400" || status === "422") return done("schema_changed", `Payloads are rejected with ${status}.`, matching.slice(0, 3));

  const failingTypes = new Set(matching.map((f) => f.type));
  const healthySince = Math.min(...matching.map((f) => f.atMs));
  const otherTypesPass = successes.some((s) => s.atMs >= healthySince && !failingTypes.has(s.type));
  if (failingTypes.size === 1) {
    return otherTypesPass
      ? done("handler_bug", `Only ${[...failingTypes][0]} fails; other types pass.`, matching.slice(0, 3))
      : done("undetermined", "Only one event type was sent, so a bug and an outage look the same.");
  }
  return done("outage", "Several event types fail with server errors.", matching.slice(0, 3));
}
