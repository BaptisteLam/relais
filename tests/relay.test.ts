import { describe, expect, it } from "vitest";
import { answer, buildRequest, HEALTHY_WORLD } from "../src/core/destination.ts";
import { applyFault, applyFix } from "../src/core/faults.ts";
import { seeded } from "../src/core/random.ts";
import { MAX_ATTEMPTS, Relay, retryDelay, type Send } from "../src/core/relay.ts";
import { EVENT_TYPES, type FaultCause, type Message, type World } from "../src/core/types.ts";
import { memorySql } from "./sqlite.ts";

const messages = (n: number, from = 0): Message[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `evt_${from + i}`,
    type: EVENT_TYPES[i % 4]!,
    bytes: [2, 8, 32, 60][Math.floor(i / 4) % 4]! * 1024,
  }));

/** Relay and destination on one virtual clock, each with its own ledger. */
function setup(world: World = { ...HEALTHY_WORLD }) {
  const sql = memorySql();
  const state = { now: 1_000_000, world, receipts: [] as string[], hits: [] as number[] };
  const send: Send = async (message, config) => {
    state.hits.push(state.now);
    const recent = state.hits.filter((t) => t > state.now - 1000).length;
    const reply = await answer(state.world, await buildRequest(message, config, state.now), state.now, recent);
    if (reply.status === 200) state.receipts.push(message.id);
    const timedOut = reply.latencyMs > config.timeoutMs;
    return timedOut
      ? { status: null, body: "", durationMs: config.timeoutMs, serverTime: null }
      : { status: reply.status, body: reply.body, durationMs: reply.latencyMs, serverTime: reply.serverTime };
  };
  const run = async (relay: Relay, forMs: number) => {
    const end = state.now + forMs;
    while (state.now < end) {
      await relay.tick(() => state.now, send);
      const wake = relay.nextWake(state.now);
      if (wake === null) return;
      state.now = Math.min(end, wake);
    }
  };
  return { sql, state, send, run, relay: new Relay(sql, seeded(1)), received: () => new Set(state.receipts) };
}

describe("relay", () => {
  it("delivers everything when the destination is healthy", async () => {
    const t = setup();
    t.relay.accept(messages(200), t.state.now);
    await t.run(t.relay, 60_000);
    expect(t.relay.counts()).toMatchObject({ accepted: 200, delivered: 200 });
    expect(t.relay.lost(t.received())).toEqual([]);
  });

  it("ignores a message accepted twice", () => {
    const t = setup();
    expect(t.relay.accept(messages(5), 0)).toBe(5);
    expect(t.relay.accept(messages(5), 0)).toBe(0);
    expect(t.relay.counts().accepted).toBe(5);
  });

  it("resumes accepted messages after a restart before the first send", async () => {
    const t = setup();
    t.relay.accept(messages(50), t.state.now);
    const restarted = new Relay(t.sql, seeded(2));
    await t.run(restarted, 60_000);
    expect(restarted.counts().delivered).toBe(50);
  });

  it("redelivers, without losing anything, after a crash between delivery and recording", async () => {
    const t = setup();
    t.relay.accept(messages(50), t.state.now);
    await expect(t.relay.tick(() => t.state.now, t.send, () => { throw new Error("crash"); })).rejects.toThrow("crash");
    expect(t.relay.counts().delivered).toBe(0);
    const restarted = new Relay(t.sql, seeded(2));
    await t.run(restarted, 60_000);
    expect(restarted.counts().delivered).toBe(50);
    expect(restarted.lost(t.received())).toEqual([]);
    expect(t.state.receipts.length).toBeGreaterThan(50); // duplicates, which the unique id lets the destination ignore
    expect(t.received().size).toBe(50);
  });

  it("keeps messages for a human once retries run out, and replays them", async () => {
    const t = setup({ ...HEALTHY_WORLD, down: true });
    t.relay.accept(messages(10), t.state.now);
    await t.run(t.relay, 600_000);
    expect(t.relay.counts().attention).toBe(10);
    expect(t.relay.messages(10).every((m) => m.attempts === MAX_ATTEMPTS)).toBe(true);
    expect(t.relay.lost(t.received())).toEqual([]);
    t.state.world = { ...HEALTHY_WORLD };
    t.relay.requeue(t.state.now);
    await t.run(t.relay, 60_000);
    expect(t.relay.counts().delivered).toBe(10);
  });

  it("reports a loss when a delivered message is missing from the destination", async () => {
    const t = setup();
    t.relay.accept(messages(3), t.state.now);
    await t.run(t.relay, 60_000);
    const received = t.received();
    received.delete("evt_1");
    expect(t.relay.lost(received)).toEqual(["evt_1"]);
  });

  it("grows retry delays up to a ceiling", () => {
    expect([1, 2, 3, 4, 5, 9].map((n) => retryDelay(n, () => 1))).toEqual([1000, 2000, 4000, 8000, 8000, 8000]);
    expect(retryDelay(1, () => 0)).toBe(500);
  });
});

describe("faults", () => {
  const fixedByConfig: FaultCause[] = [
    "secret_rotated", "clock_skew", "slow_destination", "oversized_payloads",
    "schema_changed", "endpoint_moved", "rate_limited",
  ];

  for (const cause of fixedByConfig) {
    it(`${cause}: fails, then the matching fix delivers everything`, async () => {
      const { world, config } = applyFault(cause, seeded(7));
      const t = setup(world);
      t.relay.configure(config, t.state.now);
      t.relay.accept(messages(80), t.state.now);
      await t.run(t.relay, 3_000);
      expect(t.relay.attempts(500).some((a) => a.status !== 200)).toBe(true);
      expect(t.relay.counts().delivered).toBeLessThan(80);
      t.relay.configure(applyFix(cause, t.relay.config, t.state.world, []), t.state.now);
      await t.run(t.relay, 120_000);
      expect(t.relay.counts().delivered).toBe(80);
      expect(t.relay.lost(t.received())).toEqual([]);
    });
  }

  it("handler_bug: holding the type lets the others through and keeps it safe", async () => {
    const t = setup(applyFault("handler_bug", seeded(7)).world);
    t.relay.accept(messages(80), t.state.now);
    await t.run(t.relay, 3_000);
    t.relay.configure(applyFix("handler_bug", t.relay.config, t.state.world, ["invoice.created"]), t.state.now);
    await t.run(t.relay, 120_000);
    expect(t.relay.counts()).toMatchObject({ delivered: 60, pending: 20 });
    expect(t.relay.nextWake(t.state.now)).toBeNull();
  });

  it("outage: pausing probes slowly and resumes by itself", async () => {
    const t = setup(applyFault("outage", seeded(7)).world);
    t.relay.accept(messages(80), t.state.now);
    await t.run(t.relay, 2_000);
    t.relay.configure(applyFix("outage", t.relay.config, t.state.world, []), t.state.now);
    const before = t.state.hits.length;
    await t.run(t.relay, 20_000);
    expect(t.state.hits.length - before).toBeLessThanOrEqual(12);
    t.state.world = { ...HEALTHY_WORLD };
    await t.run(t.relay, 60_000);
    expect(t.relay.counts().delivered).toBe(80);
    expect(t.relay.config.paused).toBe(false);
  });

  it("a wrong fix does not repair the fault", async () => {
    const t = setup(applyFault("secret_rotated", seeded(7)).world);
    t.relay.accept(messages(20), t.state.now);
    t.relay.configure(applyFix("clock_skew", t.relay.config, t.state.world, []), t.state.now);
    await t.run(t.relay, 5_000);
    expect(t.relay.counts().delivered).toBe(0);
  });

  it("a last try that was under way when the fix was applied doesn't set the message aside", async () => {
    const t = setup();
    t.relay.accept(messages(1), t.state.now);
    let tries = 0;
    const failing: Send = async () => {
      if (++tries === MAX_ATTEMPTS) t.relay.configure(t.relay.config, t.state.now);
      return { status: 500, body: "", durationMs: 5, serverTime: null };
    };
    while (tries < MAX_ATTEMPTS) {
      await t.relay.tick(() => t.state.now, failing);
      t.state.now = t.relay.nextWake(t.state.now) ?? t.state.now;
    }
    expect(t.relay.counts().attention).toBe(0);
    await t.run(t.relay, 60_000);
    expect(t.relay.counts().delivered).toBe(1);
  });
});
