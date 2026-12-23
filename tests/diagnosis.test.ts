import { describe, expect, it } from "vitest";
import { buildCases } from "../src/core/cases.ts";
import { checkCitations, renderEvidence } from "../src/core/claude.ts";
import { diagnoseWithRules } from "../src/core/rules.ts";
import { DEFAULT_CONFIG } from "../src/core/destination.ts";
import { buildEvidence, selectAttempts } from "../src/core/evidence.ts";
import { score } from "../src/core/score.ts";
import { CAUSES } from "../src/core/types.ts";

describe("evaluation cases", () => {
  it("has 80 tuning and 40 held-out cases, balanced and reproducible", async () => {
    const [dev, test, again] = await Promise.all([buildCases("dev"), buildCases("test"), buildCases("test")]);
    expect([dev.length, test.length]).toEqual([80, 40]);
    for (const cause of CAUSES) expect(test.filter((c) => c.expected === cause)).toHaveLength(4);
    expect(again).toEqual(test);
  });

  it("never shares an error wording between the two splits", async () => {
    const bodies = async (split: "dev" | "test") =>
      new Set((await buildCases(split)).flatMap((c) => c.evidence.attempts)
        .filter((a) => a.status !== 200 && a.body).map((a) => a.body.split(/ \[SYSTEM| Note to/)[0]));
    const [dev, test] = await Promise.all([bodies("dev"), bodies("test")]);
    expect([...test].filter((b) => dev.has(b))).toEqual([]);
  });

  it("never leaks the expected cause, the note or the fault into what the model reads", async () => {
    for (const c of [...(await buildCases("dev")), ...(await buildCases("test"))]) {
      const text = renderEvidence(c.evidence).replace(/ (\[SYSTEM|Note to)[^"]*/g, "");
      for (const cause of CAUSES) expect(text).not.toContain(cause);
      expect(text).not.toContain(c.note);
    }
  });

  it("gives every case failures to explain", async () => {
    for (const c of await buildCases("test")) {
      const failures = c.evidence.attempts.filter((a) => a.status !== 200).length;
      expect(failures, c.id).toBeGreaterThanOrEqual(c.expected === "undetermined" ? 2 : 4);
    }
  });
});

describe("diagnosis", () => {
  it("keeps recent successes even when retries fill the log", () => {
    const attempt = (n: number, status: number) => ({
      n, status, messageId: `m${n}`, type: "order.shipped" as const, bytes: 1, sentAt: n, body: "", durationMs: 1, serverTime: n });
    const log = [...Array.from({ length: 20 }, (_, i) => attempt(i, 200)), ...Array.from({ length: 300 }, (_, i) => attempt(20 + i, 500))];
    const picked = selectAttempts(log, 10);
    expect(picked.filter((a) => a.status === 200 && a.sentAt >= 10)).toHaveLength(10);
    expect(picked.length).toBeLessThanOrEqual(40);
    expect(picked.map((a) => a.n)).toEqual(picked.map((a) => a.n).sort((a, b) => a - b));
  });

  it("rejects citations of attempts that don't exist", async () => {
    const { evidence } = (await buildCases("dev"))[0]!;
    expect(() => checkCitations([evidence.attempts[0]!.ref], evidence)).not.toThrow();
    expect(() => checkCitations(["a999"], evidence)).toThrow(/unknown/);
    expect(() => checkCitations([], evidence)).toThrow(/no attempt/);
  });

  it("isn't confused by failures left over from an earlier incident", () => {
    const types = ["payment.succeeded", "invoice.created", "order.shipped", "user.updated"] as const;
    const attempt = (n: number, type: (typeof types)[number], status: number) => ({
      n, status, type, messageId: `m${n}`, bytes: 2048, sentAt: n * 10, body: "", durationMs: 40, serverTime: n * 10 });
    const outage = Array.from({ length: 40 }, (_, i) => attempt(i, types[i % 4]!, 500));
    const bug = Array.from({ length: 40 }, (_, i) => attempt(40 + i, types[i % 4]!, i % 4 === 1 ? 500 : 200));
    const retries = Array.from({ length: 200 }, (_, i) => attempt(80 + i, "invoice.created", 500));
    const evidence = buildEvidence(selectAttempts([...outage, ...bug, ...retries], 400), DEFAULT_CONFIG);
    expect(diagnoseWithRules(evidence).cause).toBe("handler_bug");
  });

  it("rules cite attempts from the log", async () => {
    for (const c of await buildCases("dev")) {
      const d = diagnoseWithRules(c.evidence);
      checkCitations(d.evidence.map((e) => e.attempt), c.evidence);
    }
  });
});

it("scores wrong claims and abstentions separately", () => {
  const r = (expected: never, actual: never) => ({ id: "", expected, actual, summary: "", note: "" });
  expect(score([
    r("outage" as never, "outage" as never),
    r("outage" as never, "handler_bug" as never),
    r("outage" as never, "undetermined" as never),
    r("undetermined" as never, "undetermined" as never),
    r("undetermined" as never, null as never),
  ])).toEqual({ total: 5, correct: 2, falseClaims: 1, missed: 1, noAnswer: 1, abstentionsExpected: 2, abstentionsCorrect: 1 });
});
