import { DurableObject, exports } from "cloudflare:workers";
import Anthropic from "@anthropic-ai/sdk";
import { diagnoseWithClaude, DiagnosisError } from "../src/core/claude.ts";
import { buildRequest, DEFAULT_CONFIG, HEALTHY_WORLD } from "../src/core/destination.ts";
import { buildEvidence, failingTypes, selectAttempts, type Evidence } from "../src/core/evidence.ts";
import { applyFault, applyFix } from "../src/core/faults.ts";
import { Relay, type Send } from "../src/core/relay.ts";
import { diagnoseWithRules } from "../src/core/rules.ts";
import { EVENT_TYPES, type AttemptResult, type Diagnosis, type EventType, type FaultCause } from "../src/core/types.ts";
import type { WorkspaceState } from "../src/lib/api-types.ts";
import { durableSql } from "./sql.ts";

const LIFETIME_MS = 24 * 60 * 60 * 1000;
const MAX_MESSAGES = 2000;
const MAX_DIAGNOSES = 8;
const SIZES_KB = [2, 4, 8, 16, 32, 48, 64];

type StoredDiagnosis = NonNullable<WorkspaceState["diagnosis"]> & { failingTypes: EventType[] };

/** One visitor's relay. Everything it needs to resume is in storage, never only in memory. */
export class Workspace extends DurableObject<Env> {
  private readonly relay: Relay;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.relay = new Relay(durableSql(ctx.storage));
  }

  private get destination() {
    return exports.Destination.getByName(this.ctx.id.toString());
  }

  async open(): Promise<void> {
    if (this.relay.get("expiresAt")) return;
    this.relay.set("expiresAt", Date.now() + LIFETIME_MS);
    await this.schedule();
  }

  exists(): boolean {
    return this.relay.get("expiresAt") !== null;
  }

  private async schedule(): Promise<void> {
    const expiresAt = this.relay.get<number>("expiresAt");
    if (expiresAt === null) return;
    await this.ctx.storage.setAlarm(Math.min(this.relay.nextWake(Date.now()) ?? expiresAt, expiresAt));
  }

  private send: Send = async (message, config): Promise<AttemptResult> => {
    const started = Date.now();
    const body = JSON.stringify(await buildRequest(message, config, started));
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), config.timeoutMs));
    try {
      const request = this.destination.fetch("https://destination/hook", { method: "POST", body });
      request.catch(() => {}); // a late failure after our timeout has nobody left to report to
      const response = await Promise.race([request, timeout]);
      if (!response) return { status: null, body: "", durationMs: config.timeoutMs, serverTime: null };
      return {
        status: response.status,
        body: await response.text(),
        durationMs: Date.now() - started,
        serverTime: Number(response.headers.get("x-server-time")),
      };
    } catch {
      return { status: null, body: "connection failed", durationMs: Date.now() - started, serverTime: null };
    }
  };

  override async alarm(): Promise<void> {
    const expiresAt = this.relay.get<number>("expiresAt");
    if (expiresAt === null) return;
    if (Date.now() >= expiresAt) {
      await this.destination.destroy();
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.relay.tick(() => Date.now(), this.send, async () => {
      if (!this.relay.get<boolean>("crash")) return;
      // Kill this instance for real: the destination has the messages, we haven't recorded it.
      this.relay.set("crash", false);
      this.relay.set("restarts", (this.relay.get<number>("restarts") ?? 0) + 1);
      await this.ctx.storage.setAlarm(Date.now() + 1000);
      await this.ctx.storage.sync();
      this.ctx.abort("Crash requested from the console");
    });
    await this.schedule();
  }

  async state(): Promise<WorkspaceState> {
    const received = await this.destination.received();
    const config = this.relay.config;
    const saved = this.relay.get<StoredDiagnosis>("diagnosis");
    return {
      counts: this.relay.counts(),
      lost: this.relay.lost(new Set(received.ids)).length,
      duplicates: received.duplicates,
      messages: this.relay.messages(400),
      attempts: this.relay.attempts(40),
      fault: this.relay.get<FaultCause>("fault"),
      heldTypes: config.heldTypes,
      paused: config.paused,
      diagnosis: saved,
      diagnosesLeft: MAX_DIAGNOSES - (this.relay.get<number>("diagnoses") ?? 0),
      restarts: this.relay.get<number>("restarts") ?? 0,
    };
  }

  /** Returns false when the workspace is full. */
  async sendMessages(count: number): Promise<boolean> {
    if (this.relay.counts().accepted + count > MAX_MESSAGES) return false;
    const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;
    this.relay.accept(
      Array.from({ length: count }, () => ({
        id: `evt_${crypto.randomUUID().slice(0, 13)}`,
        type: pick(EVENT_TYPES),
        bytes: pick(SIZES_KB) * 1024,
      })),
      Date.now(),
    );
    await this.schedule();
    return true;
  }

  async breakWith(cause: FaultCause): Promise<void> {
    const type = EVENT_TYPES[Math.floor(Math.random() * EVENT_TYPES.length)];
    const { world, config } = applyFault(cause, Math.random, type);
    await this.destination.setWorld(world);
    this.relay.set("fault", cause);
    this.relay.set("faultSince", Date.now());
    this.relay.set("diagnosis", null);
    this.relay.configure(config, Date.now());
    await this.schedule();
  }

  async restore(): Promise<void> {
    await this.destination.setWorld(HEALTHY_WORLD);
    this.relay.set("fault", null);
    this.relay.configure(DEFAULT_CONFIG, Date.now());
    await this.schedule();
  }

  async crash(): Promise<void> {
    this.relay.set("crash", true);
    await this.schedule();
  }

  /** Returns false when this workspace has used its diagnoses. */
  async diagnose(): Promise<boolean> {
    const used = this.relay.get<number>("diagnoses") ?? 0;
    if (used >= MAX_DIAGNOSES) return false;
    this.relay.set("diagnoses", used + 1);
    const since = this.relay.get<number>("faultSince") ?? 0;
    const evidence = buildEvidence(selectAttempts(this.relay.attempts(3000), since), this.relay.config);
    const { diagnosis, notice } = await this.runEngine(evidence);
    this.relay.set("diagnosis", { ...diagnosis, fixed: false, notice, failingTypes: failingTypes(evidence) } satisfies StoredDiagnosis);
    return true;
  }

  private async runEngine(evidence: Evidence): Promise<{ diagnosis: Diagnosis; notice: string | null }> {
    const fallback = (notice: string) => ({ diagnosis: diagnoseWithRules(evidence), notice });
    if (!this.env.ANTHROPIC_API_KEY) return fallback("No model key is configured here, so the rule engine answered.");
    if (!(await exports.Budget.getByName("global").take(Number(this.env.DAILY_DIAGNOSES)))) {
      return fallback("Today's model budget is used up, so the rule engine answered.");
    }
    try {
      const client = new Anthropic({ apiKey: this.env.ANTHROPIC_API_KEY, timeout: 45_000, maxRetries: 1 });
      const run = await diagnoseWithClaude(client, evidence, this.env.DIAGNOSIS_MODEL);
      return { diagnosis: run.diagnosis, notice: null };
    } catch (error) {
      console.error("diagnosis failed", error instanceof Error ? error.message : error);
      return fallback(
        error instanceof DiagnosisError
          ? "The model's answer failed validation, so the rule engine answered."
          : "The model could not be reached, so the rule engine answered.",
      );
    }
  }

  /** Runs the fix for the stored diagnosis. The visitor approves it; they never choose its content. */
  async applyFix(): Promise<boolean> {
    const saved = this.relay.get<StoredDiagnosis>("diagnosis");
    if (!saved || saved.fixed || saved.cause === "undetermined") return false;
    const world = await this.destination.getWorld();
    this.relay.configure(applyFix(saved.cause, this.relay.config, world, saved.failingTypes), Date.now());
    this.relay.set("diagnosis", { ...saved, fixed: true });
    await this.schedule();
    return true;
  }
}
