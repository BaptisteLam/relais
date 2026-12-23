import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildCases } from "../src/core/cases.ts";
import { diagnoseWithClaude, renderEvidence } from "../src/core/claude.ts";
import { buildEvidence, incidentStart, selectAttempts, type Evidence, type LoggedAttempt } from "../src/core/evidence.ts";
import { Outbox, type Deliver } from "../src/core/outbox.ts";
import { Proposals } from "../src/core/proposals.ts";
import { ActionSchema, activeActions, NO_CONTROLS, remedyFor, withAction, withoutAction, type Action } from "../src/core/remedies.ts";
import { diagnoseWithRules } from "../src/core/rules.ts";
import { diagnoseWithOpenModel, UnusableAnswer } from "../src/core/workers-ai.ts";
import { runEngine } from "../worker/engine.ts";
import { memorySql } from "./sqlite.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const URL_A = "https://a.example.com/hook";
const actions: Action[] = [{ kind: "pause" }, { kind: "hold", type: "a.b" }, { kind: "rate", perSecond: 5 }, { kind: "timeout" }];

function setup() {
  const sql = memorySql();
  const outbox = new Outbox(sql, () => 0.5);
  const t = { now: 1_000_000_000, sql, outbox, sent: [] as { id: string; at: number; timeoutMs: number }[], answer: (_id: string): number | null => 200 };
  outbox.setEndpoint(URL_A, t.now);
  outbox.markVerified(URL_A, t.now);
  const send: Deliver = async (e, _url, _secrets, timeoutMs) => {
    t.sent.push({ id: e.id, at: t.now, timeoutMs });
    return { status: t.answer(e.id), body: "reply", durationMs: 5, serverTime: null };
  };
  const add = (id: string, type = "order.paid") => outbox.accept({ id, type, payload: `{"secret":"payload"}`, key: null }, t.now);
  const runFor = async (ms: number) => {
    const end = t.now + ms;
    for (let wake = outbox.nextWake(t.now); wake !== null && wake <= end; wake = outbox.nextWake(t.now)) {
      t.now = wake;
      await outbox.tick(() => t.now, send);
    }
    t.now = end;
  };
  return Object.assign(t, { add, runFor });
}

describe("delivery settings", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => { t = setup(); });

  it("pauses: one try a minute, no retry used, then resumes alone", async () => {
    t.answer = () => 500;
    for (const id of ["a", "b", "c"]) t.add(id);
    t.outbox.control({ kind: "pause" }, true, t.now);
    await t.runFor(HOUR);
    expect(t.sent.length).toBeGreaterThanOrEqual(59);
    expect(t.sent.length).toBeLessThanOrEqual(61);
    expect(new Set(t.sent.map((s) => s.id)).size).toBe(3);
    expect(t.outbox.events({ limit: 9 }).map((e) => e.attempts)).toEqual([0, 0, 0]);
    t.answer = () => 200;
    await t.runFor(2 * MINUTE);
    expect(t.outbox.counts().delivered).toBe(3);
    expect(t.outbox.controls.paused).toBe(false);
  });

  it("resumes at once when a person undoes the pause", async () => {
    t.answer = () => 500;
    t.add("a");
    await t.runFor(HOUR);
    t.outbox.control({ kind: "pause" }, true, t.now);
    t.outbox.control({ kind: "pause" }, false, t.now);
    t.answer = () => 200;
    await t.runFor(1000);
    expect(t.outbox.counts().delivered).toBe(1);
  });

  it("holds one type without losing it, even past the history", async () => {
    t.outbox.control({ kind: "hold", type: "bad.type" }, true, t.now);
    t.add("bad", "bad.type");
    t.add("good");
    await t.runFor(100 * HOUR);
    t.outbox.sweep(t.now, 24 * HOUR);
    expect(t.sent.map((s) => s.id)).toEqual(["good"]);
    expect(t.outbox.heldCount()).toBe(1);
    t.outbox.control({ kind: "hold", type: "bad.type" }, false, t.now);
    await t.runFor(1000);
    expect(t.sent.map((s) => s.id)).toEqual(["good", "bad"]);
  });

  it("never sends more than the limit in any second", async () => {
    t.outbox.control({ kind: "rate", perSecond: 4 }, true, t.now);
    for (let i = 0; i < 20; i++) t.add(`e${i}`);
    await t.runFor(MINUTE);
    expect(t.outbox.counts().delivered).toBe(20);
    for (const { at } of t.sent) expect(t.sent.filter((s) => s.at >= at && s.at < at + 1000).length).toBeLessThanOrEqual(4);
  });

  it("waits longer when asked", async () => {
    t.outbox.control({ kind: "timeout" }, true, t.now);
    t.add("a");
    await t.runFor(1000);
    expect(t.sent[0]!.timeoutMs).toBe(25_000);
  });

  it("undoes exactly what it does", () => {
    for (const action of actions) {
      expect(activeActions(withAction(NO_CONTROLS, action))).toEqual([action]);
      expect(withoutAction(withAction(NO_CONTROLS, action), action)).toEqual(NO_CONTROLS);
    }
  });

  it("has no way to express a new address, an odd type or an absurd rate", () => {
    for (const bad of [{ kind: "endpoint", url: "https://evil.example" }, { kind: "hold", type: "a b" }, { kind: "rate", perSecond: 0 }, { kind: "rate", perSecond: 1e9 }]) {
      expect(ActionSchema.safeParse(bad).success).toBe(false);
    }
    expect(ActionSchema.parse({ kind: "pause", url: "https://evil.example" })).toEqual({ kind: "pause" });
  });
});

describe("evidence from a real project", () => {
  const attempt = (n: number, sentAt: number, status: number | null, body = ""): LoggedAttempt =>
    ({ n, type: "order.paid", bytes: 2048, sentAt, status, body, durationMs: 40, serverTime: sentAt });

  it("starts at the latest run of failures, not at an older incident", () => {
    const log = [attempt(1, 0, 500), attempt(2, 5 * HOUR, 200), attempt(3, 5 * HOUR + 1, 500), attempt(4, 5 * HOUR + 2, 200), attempt(5, 5 * HOUR + 3, 500)];
    expect(incidentStart(log)).toBe(5 * HOUR + 1);
    expect(incidentStart([attempt(1, 0, 200)])).toBeNull();
  });

  it("never contains an event's body", async () => {
    const t = setup();
    t.answer = () => 500;
    t.add("a");
    await t.runFor(HOUR);
    const log = t.outbox.log(0, 100);
    const text = renderEvidence(buildEvidence(selectAttempts(log, incidentStart(log)!), { timeoutMs: 10_000, heldTypes: [], clockOffsetMs: 0 }));
    expect(text).toContain("reply");
    expect(text).not.toContain("payload\"");
    expect(text).not.toContain("secret");
  });

  it("calls a refused connection an outage, not slowness", () => {
    const log = [1, 2, 3, 4].map((n) => attempt(n, n, null, "Couldn't connect to the endpoint."));
    const evidence = buildEvidence(log, { timeoutMs: 10_000, heldTypes: [], clockOffsetMs: 0 });
    expect(diagnoseWithRules(evidence).cause).toBe("outage");
    expect(renderEvidence(evidence)).toContain("no connection");
    expect(remedyFor("outage", evidence)).toEqual({ kind: "pause" });
  });

  it("only offers a setting for causes Relais can act on", async () => {
    const { evidence } = (await buildCases("dev")).find((c) => c.expected === "handler_bug")!;
    const failing = evidence.attempts.find((a) => a.status !== 200)!.type;
    expect(remedyFor("handler_bug", evidence)).toEqual({ kind: "hold", type: failing });
    for (const cause of ["secret_rotated", "clock_skew", "endpoint_moved", "schema_changed", "undetermined"] as const) expect(remedyFor(cause, evidence)).toBeNull();
  });
});

describe("suggestions", () => {
  const suggestion = (action: Action, source: "agent" | "diagnosis" = "agent") => ({ action, reason: "because", source, author: "Agent" });

  it("are answered once", () => {
    const p = new Proposals(memorySql());
    const { id } = p.create(suggestion({ kind: "pause" }), 1)!;
    expect(p.decide(id, "dismissed", "Ada", 2)).toEqual({ kind: "pause" });
    expect(p.decide(id, "applied", "Ada", 3)).toBeNull();
    expect(p.decide("nope", "applied", "Ada", 3)).toBeNull();
    expect(p.list()[0]).toMatchObject({ state: "dismissed", decidedBy: "Ada" });
  });

  it("don't pile up", () => {
    const p = new Proposals(memorySql());
    expect(p.create(suggestion({ kind: "pause" }), 1)!.id).toBe(p.create(suggestion({ kind: "pause" }), 2)!.id);
    for (let i = 0; i < 9; i++) expect(p.create(suggestion({ kind: "hold", type: `t${i}` }), 3)).not.toBeNull();
    expect(p.create(suggestion({ kind: "timeout" }), 4)).toBeNull();
  });

  it("from an older diagnosis disappear, an agent's stay", () => {
    const p = new Proposals(memorySql());
    p.create(suggestion({ kind: "pause" }, "diagnosis"), 1);
    p.create(suggestion({ kind: "timeout" }), 1);
    p.withdrawDiagnosis();
    expect(p.list().map((x) => x.action.kind)).toEqual(["timeout"]);
  });
});

describe("engine", () => {
  /** A real SDK client whose network is replaced, so requests and answers go through the SDK's own code. */
  function fakeClaude(output: unknown, extra: Record<string, unknown> = {}, status = 200) {
    const requests: any[] = [];
    const fetch = async (_url: unknown, init?: { body?: unknown }) => {
      requests.push(JSON.parse(String(init?.body)));
      return Response.json(status === 200 ? {
        id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-6", stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "text", text: typeof output === "string" ? output : JSON.stringify(output) }], usage: { input_tokens: 10, output_tokens: 5 }, ...extra,
      } : { type: "error", error: { type: "api_error", message: "no" } }, { status });
    };
    return { client: new Anthropic({ apiKey: "test", maxRetries: 0, fetch: fetch as typeof globalThis.fetch }), requests };
  }
  const ask = (client: Anthropic) => async (evidence: Evidence) => (await diagnoseWithClaude(client, evidence, "claude-opus-5-6")).diagnosis;
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

  it("returns the model's answer and sends only the log", async () => {
    const { evidence, note } = (await buildCases("dev"))[0]!;
    const { client, requests } = fakeClaude({ rival: "handler_bug", ruledOutBy: "a1", cause: "outage", summary: "Down.", evidence: [{ attempt: evidence.attempts[0]!.ref, why: "500" }] });
    const run = await runEngine(evidence, async () => ask(client));
    expect(run).toMatchObject({ notice: null, diagnosis: { cause: "outage", engine: "claude", model: "claude-opus-5-6" } });
    expect(requests[0]).toMatchObject({ model: "claude-opus-5-6", output_config: { effort: "medium" } });
    expect(JSON.stringify(requests[0])).not.toContain(note);
  });

  it.each([
    ["an invented attempt", { rival: "handler_bug", ruledOutBy: "a1", cause: "outage", summary: "x", evidence: [{ attempt: "a9999", why: "x" }] }, {}, 200, /failed validation/],
    ["a refusal", { rival: "handler_bug", ruledOutBy: "a1", cause: "outage", summary: "x", evidence: [] }, { stop_reason: "refusal" }, 200, /failed validation/],
    ["text that isn't the format", "not json", {}, 200, /rule engine answered/],
    ["an API error", {}, {}, 500, /could not be reached/],
  ])("falls back to the rules after %s", async (_name, output, extra, status, notice) => {
    const { evidence } = (await buildCases("dev"))[0]!;
    const run = await runEngine(evidence, async () => ask(fakeClaude(output, extra, status).client));
    expect(run.diagnosis.engine).toBe("rules");
    expect(run.notice).toMatch(notice);
  });

  it("doesn't call the model without permission", async () => {
    const { evidence } = (await buildCases("dev"))[0]!;
    const run = await runEngine(evidence, async () => "Quota used.");
    expect(run).toMatchObject({ notice: "Quota used.", diagnosis: { engine: "rules" } });
  });
});

describe("open model", () => {
  const good = { rival: "outage", ruledOutBy: "a1", cause: "handler_bug", summary: "One type fails.", evidence: [{ attempt: "a1", why: "passes" }] };
  const reply = (content: unknown, finish_reason = "stop") => async () =>
    ({ choices: [{ finish_reason, message: { content: typeof content === "string" ? content : JSON.stringify(content) } }], usage: { neurons: 90 } });

  it("returns the answer and its cost, without the working notes", async () => {
    const { evidence } = (await buildCases("dev"))[0]!;
    const run = await diagnoseWithOpenModel(reply(good), evidence, "@cf/x/y");
    expect(run).toEqual({ neurons: 90, diagnosis: { cause: "handler_bug", summary: "One type fails.", evidence: good.evidence, engine: "workers-ai", model: "@cf/x/y" } });
  });

  it.each([
    ["a range of attempts", { ...good, evidence: [{ attempt: "a1-a7", why: "x" }] }, "stop"],
    ["no evidence", { ...good, evidence: [] }, "stop"],
    ["an unknown cause", { ...good, cause: "aliens" }, "stop"],
    ["broken JSON", "{", "stop"],
    ["an answer cut short", good, "length"],
  ])("rejects %s, and still counts its cost", async (_name, content, finish) => {
    const { evidence } = (await buildCases("dev"))[0]!;
    const error = await diagnoseWithOpenModel(reply(content, finish), evidence, "@cf/x/y").catch((e) => e);
    expect(error).toBeInstanceOf(UnusableAnswer);
    expect(error.neurons).toBe(90);
  });

  it("counts failures by type in the text, without naming a cause", async () => {
    const { evidence } = (await buildCases("dev")).find((c) => c.expected === "handler_bug")!;
    const text = renderEvidence(evidence);
    expect(text).toMatch(/by event type \(4 sent\).*payment\.succeeded 12 failed, 0 passed/);
    expect(text).not.toContain("handler_bug");
  });

  it("dates a clock drift from when it began", async () => {
    const { evidence } = (await buildCases("dev")).find((c) => c.expected === "clock_skew")!;
    for (const a of evidence.attempts) expect(Math.abs(a.clockGapS!) > evidence.signatureToleranceS).toBe(a.status !== 200);
  });
});
