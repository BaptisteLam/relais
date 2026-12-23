import { DurableObject } from "cloudflare:workers";
import { alertBody, type AlertTarget, type Notice } from "../src/core/alerts.ts";
import { buildEvidence, incidentStart, selectAttempts, type Evidence } from "../src/core/evidence.ts";
import { modelName } from "../src/core/types.ts";
import { Outbox } from "../src/core/outbox.ts";
import { Proposals, type Proposal } from "../src/core/proposals.ts";
import { activeActions, remedyFor, sameAction, type Action } from "../src/core/remedies.ts";
import type { AlertState, EventDetail, ProjectActivity, ProjectDiagnosis, ProjectHealth } from "../src/lib/platform-types.ts";
import { deliver } from "./deliver.ts";
import type { EngineRun } from "./engine.ts";
import { durableSql } from "./sql.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_STORED_BYTES = 1024 ** 3;
const MIN_FAILURES = 3;
const MAX_LOG = 1000;
/** Longer than the model call and its retry, so a lost request never blocks the next diagnosis for long. */
const DIAGNOSIS_LEASE_MS = 100_000;
const failure = (a: { status: number | null }) => a.status === null || a.status < 200 || a.status >= 300;

/** One project's events, deliveries and signing secret. The worker checks who is asking before it calls this. */
export class Project extends DurableObject<Env> {
  private readonly outbox: Outbox;
  private readonly proposals: Proposals;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = durableSql(ctx.storage);
    this.outbox = new Outbox(sql);
    this.proposals = new Proposals(sql);
  }

  private get retentionMs(): number {
    return (this.outbox.get<number>("retentionDays") ?? 3) * DAY_MS;
  }

  private async schedule(): Promise<void> {
    const now = Date.now();
    const oldest = this.outbox.oldest();
    const sweep = oldest === null ? null : Math.max(oldest + this.retentionMs, now + HOUR_MS);
    const times = [this.outbox.nextWake(now), sweep].filter((t) => t !== null);
    if (times.length) await this.ctx.storage.setAlarm(Math.min(...times));
  }

  override async alarm(): Promise<void> {
    await this.outbox.tick(() => Date.now(), (event, url, secrets, timeoutMs) => deliver(url, event.id, event.payload, secrets, timeoutMs));
    this.outbox.sweep(Date.now(), this.retentionMs);
    await this.schedule();
    const change = this.outbox.incidentChange();
    if (change) await this.alert(change);
  }

  /** Null when the project has no room left. */
  async accept(event: { id: string; type: string; payload: string; key: string | null }, retentionDays: number): Promise<{ id: string; duplicate: boolean } | null> {
    if (this.ctx.storage.sql.databaseSize > MAX_STORED_BYTES) return null;
    if (this.outbox.get("retentionDays") !== retentionDays) this.outbox.set("retentionDays", retentionDays);
    const accepted = this.outbox.accept(event, Date.now());
    await this.schedule();
    return accepted;
  }

  async setRetention(days: number): Promise<void> {
    this.outbox.set("retentionDays", days);
    await this.schedule();
  }

  /** Null when it was sent, otherwise why not. An alert is tried once: the project page always shows the truth. */
  async alert(notice: Notice): Promise<string | null> {
    const target = this.outbox.get<AlertTarget>("alert");
    if (!target) return "Add an address first.";
    let error: string | null = null;
    try {
      const response = await fetch(target.url, {
        method: "POST", redirect: "manual", headers: { "content-type": "application/json" }, body: alertBody(target, notice), signal: AbortSignal.timeout(5000),
      });
      await response.body?.cancel();
      if (!response.ok) error = `${target.kind === "slack" ? "Slack" : "Discord"} answered ${response.status}. Check that the address still exists.`;
    } catch {
      error = `Couldn't reach ${target.kind === "slack" ? "Slack" : "Discord"}.`;
    }
    this.outbox.set("alertError", error);
    return error;
  }

  setAlert(target: AlertTarget | null): void {
    this.outbox.set("alert", target);
    this.outbox.set("alertError", null);
  }

  rename(name: string): void {
    const target = this.outbox.get<AlertTarget>("alert");
    if (target) this.outbox.set("alert", { ...target, name });
  }

  /** The address itself is a secret, so only its end is shown. */
  alertState(): AlertState | null {
    const target = this.outbox.get<AlertTarget>("alert");
    return target && { kind: target.kind, hint: target.url.slice(-4), error: this.outbox.get<string>("alertError") };
  }

  health(): ProjectHealth {
    const { endpoint } = this.outbox;
    const { retrying, attention } = this.outbox.counts();
    return { hours: this.outbox.health(Date.now()), ready: endpoint?.verified ?? false, retrying, attention };
  }

  activity(query: { state: string | null; before: number | null; search: string | null }): ProjectActivity {
    return {
      endpoint: this.outbox.endpoint,
      counts: this.outbox.counts(),
      board: this.outbox.events({ limit: 200 }).reverse().map(({ id, type, state, attempts }) => ({ id, type, state, attempts })),
      events: this.outbox.events({ ...query, limit: 50 }),
      recentFailures: this.outbox.log(Date.now() - DAY_MS, MAX_LOG).filter(failure).length,
      diagnosis: this.outbox.get<ProjectDiagnosis>("diagnosis"),
      proposals: this.proposals.list(),
      controls: this.outbox.controls,
      held: this.outbox.heldCount(),
      health: this.outbox.health(Date.now()),
      alert: this.alertState(),
    };
  }

  /** The evidence of the latest incident, for one diagnosis at a time. */
  startDiagnosis(): { evidence: Evidence } | { error: string } {
    const now = Date.now();
    if ((this.outbox.get<number>("diagnosing") ?? 0) > now) return { error: "A diagnosis is already running. It takes a minute at most." };
    const log = this.outbox.log(now - DAY_MS, MAX_LOG);
    const failures = log.filter(failure).length;
    if (failures < MIN_FAILURES) {
      return { error: `Not enough to go on: ${failures} failed ${failures === 1 ? "try" : "tries"} in the last 24 hours, and a diagnosis needs ${MIN_FAILURES}.` };
    }
    this.outbox.set("diagnosing", now + DIAGNOSIS_LEASE_MS);
    const { held: heldTypes, timeoutMs } = this.outbox.controls;
    return { evidence: buildEvidence(selectAttempts(log, incidentStart(log)!), { timeoutMs, heldTypes, clockOffsetMs: 0 }) };
  }

  cancelDiagnosis(): void {
    this.outbox.set("diagnosing", 0);
  }

  finishDiagnosis({ diagnosis, notice }: EngineRun, evidence: Evidence): ProjectDiagnosis {
    const now = Date.now();
    const saved: ProjectDiagnosis = {
      ...diagnosis, notice, at: now,
      evidence: diagnosis.evidence.map(({ attempt, why }) => {
        const { type, status } = evidence.attempts.find((a) => a.ref === attempt)!;
        return { attempt, why, type, status, eventId: this.outbox.eventOfAttempt(Number(attempt.slice(1))) };
      }),
    };
    const action = remedyFor(diagnosis.cause, evidence);
    this.ctx.storage.transactionSync(() => {
      this.outbox.set("diagnosis", saved);
      this.outbox.set("diagnosing", 0);
      this.proposals.withdrawDiagnosis();
      if (action && !this.active(action)) {
        this.proposals.create({ action, reason: diagnosis.summary, source: "diagnosis", author: diagnosis.engine === "rules" ? "Rule engine" : modelName(diagnosis.model) }, now);
      }
    });
    return saved;
  }

  private active(action: Action): boolean {
    return activeActions(this.outbox.controls).some((a) => sameAction(a, action));
  }

  /** Records a suggestion. It changes nothing until a person applies it. */
  propose(action: Action, reason: string, author: string): { proposal: Proposal } | { error: string } {
    if (action.kind === "hold" && !this.outbox.hasType(action.type)) return { error: `This project has no "${action.type}" event.` };
    if (this.active(action)) return { error: "This setting is already in force." };
    if (action.kind === "resend" && this.outbox.counts().attention === 0) return { error: "No event is set aside." };
    const proposal = this.proposals.create({ action, reason, source: "agent", author }, Date.now());
    return proposal ? { proposal } : { error: "Ten suggestions are already waiting for an answer." };
  }

  /** A person's answer to a suggestion. The change comes from what was stored, never from the request. */
  async decide(id: string, apply: boolean, by: string): Promise<boolean> {
    const now = Date.now();
    const done = this.ctx.storage.transactionSync(() => {
      const action = this.proposals.decide(id, apply ? "applied" : "dismissed", by, now);
      if (action && apply) this.outbox.control(action, true, now);
      return action !== null;
    });
    if (done) await this.schedule();
    return done;
  }

  async undo(action: Action): Promise<void> {
    this.outbox.control(action, false, Date.now());
    await this.schedule();
  }

  event(id: string): EventDetail | null {
    return this.outbox.event(id);
  }

  setEndpoint(url: string): void {
    this.outbox.setEndpoint(url, Date.now());
  }

  /** The endpoint proves it expects us by sending back a random code. */
  async verify(): Promise<{ ok: boolean; reason: string }> {
    const { endpoint } = this.outbox;
    if (!endpoint) return { ok: false, reason: "Add an endpoint first." };
    const challenge = crypto.randomUUID();
    const body = JSON.stringify({ type: "relais.verification", timestamp: new Date().toISOString(), data: { challenge } });
    const reply = await deliver(endpoint.url, `ver_${crypto.randomUUID()}`, body, this.outbox.secrets(Date.now()), this.outbox.controls.timeoutMs);
    if (reply.status === null) return { ok: false, reason: reply.body };
    if (reply.status < 200 || reply.status >= 300) return { ok: false, reason: `Your endpoint answered ${reply.status} instead of 200.` };
    if (!reply.body.includes(challenge)) return { ok: false, reason: "Your endpoint answered, but without the challenge we sent." };
    if (!this.outbox.markVerified(endpoint.url, Date.now())) return { ok: false, reason: "The endpoint changed while we were checking it. Try again." };
    await this.schedule();
    return { ok: true, reason: "" };
  }

  secret(): string {
    return this.outbox.secrets(Date.now())[0]!;
  }

  rotate(): string {
    return this.outbox.rotateSecret(Date.now());
  }

  async replay(id: string): Promise<boolean> {
    const done = this.outbox.replay(id, Date.now());
    if (done) await this.schedule();
    return done;
  }

  async replayAll(): Promise<number> {
    const count = this.outbox.replayAll(Date.now());
    if (count) await this.schedule();
    return count;
  }

  async destroy(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
