import { describe, expect, it } from "vitest";
import { alertBody, checkAlertUrl } from "../src/core/alerts.ts";
import { readInbound } from "../src/core/inbound.ts";
import { Outbox } from "../src/core/outbox.ts";
import { SLOT_MS, Uptime } from "../src/core/uptime.ts";
import { signatureHeaders } from "../src/core/signature.ts";
import { VERIFY_NODE } from "../src/lib/snippets.ts";
import { memorySql } from "./sqlite.ts";

const DAY = 86_400_000;

describe("webhooks from other services", () => {
  const read = (headers: Record<string, string>, body: Record<string, unknown>) => readInbound(new Headers(headers), body);
  it("finds the type and the id where each service puts them", () => {
    expect(read({}, { object: "event", id: "evt_1", type: "invoice.paid" })).toEqual({ type: "invoice.paid", key: "in:evt_1" });
    expect(read({ "x-github-event": "pull_request", "x-github-delivery": "d1" }, { action: "opened" })).toEqual({ type: "github.pull_request.opened", key: "in:d1" });
    expect(read({ "x-shopify-topic": "orders/paid", "x-shopify-webhook-id": "s1" }, {})).toEqual({ type: "shopify.orders.paid", key: "in:s1" });
    expect(read({ "webhook-id": "m1" }, { type: "user.created" })).toEqual({ type: "user.created", key: "in:m1" });
  });
  it("accepts one it doesn't know, without guessing an id", () => {
    expect(read({}, { id: "42", hello: 1 })).toEqual({ type: "webhook.received", key: null });
    expect(read({}, { type: "<script>" }).type).toBe("webhook.received");
    expect(read({ "webhook-id": "x".repeat(500) }, {}).key).toBeNull();
  });
});

describe("alerts", () => {
  it.each(["https://hooks.slack.com/services/T0/B0/abc", "https://discord.com/api/webhooks/123/ab-C_d"])("accepts %s", (url) => {
    expect(checkAlertUrl(url, false)).toMatchObject({ url });
  });
  it.each([
    "https://hooks.slack.com.evil.example/services/T0/B0/abc", "https://evil.example/?https://hooks.slack.com/services/", "http://hooks.slack.com/services/a/b/c",
    "https://user@hooks.slack.com/services/a/b/c", "https://discord.com/login", "https://hooks.slack.com:8443/services/a/b/c", "http://localhost:4000/", "nope",
  ])("refuses %s", (url) => {
    expect(checkAlertUrl(url, false)).toHaveProperty("error");
  });
  it("can't be made to notify a whole channel from a project's name", () => {
    const target = { url: "", name: "<!channel> @everyone *x*", link: "https://r.example/p" };
    expect(alertBody({ ...target, kind: "slack" }, { kind: "failing", count: 1 })).not.toContain("<!channel>");
    expect(JSON.parse(alertBody({ ...target, kind: "discord" }, { kind: "failing", count: 1 })).allowed_mentions).toEqual({ parse: [] });
  });
});

describe("incidents and health", () => {
  function setup() {
    const outbox = new Outbox(memorySql(), () => 0.5);
    const t = { now: 1_000_000_000_000, status: 500 };
    outbox.setEndpoint("https://a.example/", t.now);
    outbox.markVerified("https://a.example/", t.now);
    const step = async () => {
      t.now = Math.max(t.now, outbox.nextWake(t.now)!);
      await outbox.tick(() => t.now, async () => ({ status: t.status, body: "", durationMs: 20, serverTime: null }));
      return outbox.incidentChange();
    };
    const add = (id: string, type = "order.paid") => outbox.accept({ id, type, payload: "{}", key: null }, t.now);
    return { outbox, t, step, add };
  }
  it("announces a lasting failure once, then the recovery once", async () => {
    const { t, step, add } = setup();
    add("e1");
    expect([await step(), await step()]).toEqual([null, null]);
    expect(await step()).toEqual({ kind: "failing", count: 1 });
    expect(await step()).toBeNull();
    t.status = 200;
    expect(await step()).toEqual({ kind: "recovered", attention: 0 });
  });
  it("stays quiet for a failure that recovers by itself", async () => {
    const { t, step, add } = setup();
    add("e1");
    expect(await step()).toBeNull();
    t.status = 200;
    expect(await step()).toBeNull();
  });
  it("adds up tries by hour", async () => {
    const { outbox, t, step, add } = setup();
    add("e1");
    await step();
    t.status = 200;
    await step();
    const hours = outbox.health(t.now);
    expect(hours).toHaveLength(24);
    expect(hours.reduce((n, h) => n + h.ok, 0)).toBe(1);
    expect(hours.reduce((n, h) => n + h.failed, 0)).toBe(1);
    expect(outbox.health(t.now + DAY * 2).every((h) => h.ok + h.failed === 0)).toBe(true);
  });
  it("searches by type and by id, without wildcards", () => {
    const { outbox, add } = setup();
    add("evt_a", "order.paid");
    add("evt_b", "user_created");
    const find = (search: string) => outbox.events({ search, limit: 10 }).map((e) => e.id);
    expect([find("paid"), find("evt_b"), find("%"), find("_")]).toEqual([["evt_a"], ["evt_b"], [], ["evt_b"]]);
  });
});

describe("measured status", () => {
  const start = 20_000 * DAY;
  const check = (ok: boolean) => [{ part: "accounts" as const, ok, ms: 3 }, { part: "delivery" as const, ok, ms: 9 }];
  it("shows nothing before the first check", () => {
    expect(new Uptime(memorySql()).report(start)).toBeNull();
  });
  it("counts a failed check and a missing one the same way", () => {
    const u = new Uptime(memorySql());
    u.record(start, check(true));
    u.record(start + SLOT_MS, check(false));
    u.record(start + 3 * SLOT_MS, check(true));
    const [part] = u.report(start + 3 * SLOT_MS + 1000)!.parts;
    expect(part).toMatchObject({ passed: 2, expected: 4, uptime: 0.5, ok: true });
  });
  it("drops when the monitor itself stops", () => {
    const u = new Uptime(memorySql());
    u.record(start, check(true));
    expect(u.report(start + 10 * SLOT_MS)!.parts[0]).toMatchObject({ passed: 1, expected: 10 });
  });
  it("counts one check per five minutes, however many are made", () => {
    const u = new Uptime(memorySql());
    for (let i = 0; i < 5; i++) u.record(start + i * 1000, check(true));
    expect(u.report(start + 6000)!.parts[0]).toMatchObject({ passed: 1, expected: 1 });
  });
  it("splits days and leaves the ones before the first check empty", () => {
    const u = new Uptime(memorySql());
    u.record(start - SLOT_MS, check(true));
    u.record(start, check(true));
    const days = u.report(start + 1000)!.parts[0]!.days;
    expect(days.slice(-2).map((d) => d && [d.passed, d.expected])).toEqual([[1, 1], [1, 1]]);
    expect(days.slice(0, -2).every((d) => d === null)).toBe(true);
  });
});

describe("the code shown in the documentation", () => {
  it("accepts a real signature, and refuses a changed body, an old request and another secret", async () => {
    const { isFromRelais } = await import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(VERIFY_NODE)}`);
    const [a, b] = [1, 2].map((n) => `whsec_${btoa(String(n).repeat(32))}`) as [string, string];
    const signed = async (secrets: string[], at = Date.now()) => new Headers(await signatureHeaders("evt_1", "{}", secrets, at));
    expect(isFromRelais(a, await signed([a]), "{}")).toBe(true);
    expect(isFromRelais(a, await signed([b, a]), "{}")).toBe(true);
    expect(isFromRelais(a, await signed([a]), "{ }")).toBe(false);
    expect(isFromRelais(a, await signed([b]), "{}")).toBe(false);
    expect(isFromRelais(a, await signed([a], Date.now() - 600_000), "{}")).toBe(false);
  });
});
