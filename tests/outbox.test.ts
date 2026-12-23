import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MAX_TRIES, Outbox, type Deliver } from "../src/core/outbox.ts";
import { seeded } from "../src/core/random.ts";
import { signatureHeaders } from "../src/core/signature.ts";
import { memorySql } from "./sqlite.ts";

const HOUR = 3_600_000;
const URL_A = "https://a.example.com/hook";

function setup({ verified = true } = {}) {
  const sql = memorySql();
  const state = { now: 1_000_000_000, status: 200 as number | null, sent: [] as { id: string; url: string }[] };
  const outbox = new Outbox(sql, seeded(1));
  outbox.setEndpoint(URL_A, state.now);
  if (verified) outbox.markVerified(URL_A, state.now);
  const send: Deliver = async (event, url) => {
    state.sent.push({ id: event.id, url });
    return { status: state.status, body: "", durationMs: 5, serverTime: null };
  };
  const add = (id: string, key: string | null = null) => outbox.accept({ id, type: "order.paid", payload: "{}", key }, state.now);
  const run = async (box = outbox) => {
    for (let wake = box.nextWake(state.now); wake !== null; wake = box.nextWake(state.now)) {
      state.now = wake;
      await box.tick(() => state.now, send);
    }
  };
  return { sql, state, outbox, send, add, run };
}

describe("outbox", () => {
  it("delivers what it accepts", async () => {
    const t = setup();
    for (let i = 0; i < 60; i++) t.add(`e${i}`);
    await t.run();
    expect(t.outbox.counts()).toEqual({ pending: 0, retrying: 0, delivered: 60, attention: 0 });
    expect(t.state.sent.map((s) => s.id)).toEqual(Array.from({ length: 60 }, (_, i) => `e${i}`));
  });

  it("returns the first event when an idempotency key is repeated", async () => {
    const t = setup();
    expect(t.add("e1", "order-7")).toEqual({ id: "e1", duplicate: false });
    expect(t.add("e2", "order-7")).toEqual({ id: "e1", duplicate: true });
    await t.run();
    expect(t.state.sent).toHaveLength(1);
  });

  it("sends again after a crash between delivery and recording", async () => {
    const t = setup();
    t.add("e1");
    await expect(t.outbox.tick(() => t.state.now, async (...args) => { await t.send(...args); throw new Error("crash"); })).rejects.toThrow("crash");
    const restarted = new Outbox(t.sql, seeded(2));
    expect(restarted.counts().delivered).toBe(0);
    await t.run(restarted);
    expect(restarted.counts().delivered).toBe(1);
    expect(t.state.sent).toHaveLength(2);
  });

  it("holds events until the endpoint is verified", async () => {
    const t = setup({ verified: false });
    t.add("e1");
    expect(t.outbox.nextWake(t.state.now)).toBeNull();
    expect(await t.outbox.tick(() => t.state.now, t.send)).toBe(0);
    expect(t.outbox.markVerified("https://other.example.com/", t.state.now)).toBe(false);
    t.outbox.markVerified(URL_A, t.state.now);
    await t.run();
    expect(t.state.sent).toEqual([{ id: "e1", url: URL_A }]);
  });

  it("holds waiting events again when the address changes", async () => {
    const t = setup();
    t.state.status = 500;
    t.add("e1");
    await t.outbox.tick(() => t.state.now, t.send);
    t.outbox.setEndpoint("https://b.example.com/hook", t.state.now);
    expect(t.outbox.nextWake(t.state.now)).toBeNull();
    t.state.status = 200;
    t.outbox.markVerified("https://b.example.com/hook", t.state.now);
    await t.run();
    expect(t.state.sent.at(-1)).toEqual({ id: "e1", url: "https://b.example.com/hook" });
  });

  it("sets an event aside after about a day, and sends it on request", async () => {
    const t = setup();
    const start = t.state.now;
    t.state.status = null;
    t.add("e1");
    await t.run();
    expect(t.state.sent).toHaveLength(MAX_TRIES);
    expect(MAX_TRIES).toBe(11);
    expect(t.state.now - start).toBeGreaterThan(20 * HOUR);
    expect(t.state.now - start).toBeLessThan(26 * HOUR);
    expect(t.outbox.counts().attention).toBe(1);
    t.state.status = 204;
    expect(t.outbox.replay("missing", t.state.now)).toBe(false);
    expect(t.outbox.replay("e1", t.state.now)).toBe(true);
    await t.run();
    expect(t.outbox.counts().delivered).toBe(1);
    expect(t.outbox.event("e1")!.tries).toHaveLength(12);
  });

  it("treats a redirect as a failure", async () => {
    const t = setup();
    t.state.status = 302;
    t.add("e1");
    await t.outbox.tick(() => t.state.now, t.send);
    expect(t.outbox.counts().retrying).toBe(1);
  });

  it("signs with both secrets for a day after a rotation", () => {
    const t = setup();
    const [first] = t.outbox.secrets(t.state.now);
    const second = t.outbox.rotateSecret(t.state.now);
    expect(t.outbox.secrets(t.state.now + 23 * HOUR)).toEqual([second, first]);
    expect(t.outbox.secrets(t.state.now + 25 * HOUR)).toEqual([second]);
  });

  it("deletes old finished events and keeps the ones it still has to deliver", async () => {
    const t = setup();
    t.add("done");
    await t.outbox.tick(() => t.state.now, t.send);
    t.state.status = 500;
    t.add("retrying");
    await t.outbox.tick(() => t.state.now, t.send);
    expect(t.outbox.sweep(t.state.now + 73 * HOUR, 72 * HOUR)).toBe(1);
    expect(t.outbox.event("done")).toBeNull();
    expect(t.outbox.event("retrying")).not.toBeNull();
  });

  it("pages through events by state", () => {
    const t = setup();
    for (let i = 0; i < 5; i++) t.add(`e${i}`);
    const page = t.outbox.events({ limit: 2 });
    expect(page.map((e) => e.id)).toEqual(["e4", "e3"]);
    expect(t.outbox.events({ limit: 9, before: page[1]!.seq }).map((e) => e.id)).toEqual(["e2", "e1", "e0"]);
    expect(t.outbox.events({ limit: 9, state: "delivered" })).toEqual([]);
  });
});

it("signs the way Standard Webhooks describes", async () => {
  const secrets = [Buffer.alloc(32, 7), Buffer.alloc(32, 9)];
  const headers = await signatureHeaders("evt_1", '{"a":1}', secrets.map((s) => `whsec_${s.toString("base64")}`), 1_700_000_000_123);
  const expected = secrets.map((s) => `v1,${createHmac("sha256", s).update('evt_1.1700000000.{"a":1}').digest("base64")}`).join(" ");
  expect(headers).toEqual({ "webhook-id": "evt_1", "webhook-timestamp": "1700000000", "webhook-signature": expected });
});

it("a last try to the old address doesn't use up the tries of the new one", async () => {
  const t = setup();
  t.add("e1");
  let tries = 0;
  const failing: Deliver = async () => {
    if (++tries === MAX_TRIES) t.outbox.setEndpoint("https://b.example.com/hook", t.state.now);
    return { status: 500, body: "", durationMs: 5, serverTime: null };
  };
  while (tries < MAX_TRIES) {
    await t.outbox.tick(() => t.state.now, failing);
    t.state.now = t.outbox.nextWake(t.state.now) ?? t.state.now;
  }
  expect(t.outbox.counts()).toMatchObject({ pending: 1, attention: 0 });
  t.outbox.markVerified("https://b.example.com/hook", t.state.now);
  await t.run();
  expect(t.outbox.counts().delivered).toBe(1);
});
