import { LoaderCircle, RotateCcw } from "lucide-react";
import { Board, Counters } from "@/components/board.tsx";
import { Button } from "@/components/ui/button.tsx";
import { CAUSE_INFO } from "@/core/faults.ts";
import { CAUSES, type Attempt, type FaultCause } from "@/core/types.ts";
import type { WorkspaceState } from "@/lib/api-types.ts";
import type { useWorkspace } from "@/lib/use-workspace.ts";

const FAULTS = CAUSES.filter((c): c is FaultCause => c !== "undetermined");
const passed = (a: Attempt) => a.status !== null && a.status < 300;

export function Console({ state, busy, error, act, reset }: ReturnType<typeof useWorkspace>) {
  const locked = busy !== null;
  return (
    <div className="shell py-10">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-4xl">Console</h1>
        <Button disabled={locked} onClick={() => act("messages")}>Send 100 messages</Button>
        <Button variant="outline" disabled={locked || !state?.counts.accepted} onClick={() => act("crash")}>Kill the relay mid-delivery</Button>
      </div>
      <p role="status" className="mt-3 min-h-6 text-sm text-soft">
        {error ? <span className="text-bad">{error}</span> : status(state)}
        {error?.includes("new one") && <button className="ml-2 text-ink underline underline-offset-4" onClick={reset}>Start a new workspace</button>}
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0">
          <Board state={state} />
          <div className="mt-px"><Counters state={state} /></div>
          <section className="mt-12">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 className="text-2xl">Break something</h2>
              <Button variant="outline" disabled={locked || !state?.fault} onClick={() => act("restore")}><RotateCcw />Repair the destination</Button>
            </div>
            <div className="mt-5 grid gap-px border border-line bg-line sm:grid-cols-2 xl:grid-cols-3">
              {FAULTS.map((cause) => (
                <button key={cause} disabled={locked} aria-pressed={state?.fault === cause} onClick={() => act("fault", cause)}
                  className="bg-ground p-4 text-left transition-colors hover:bg-raised disabled:cursor-default aria-pressed:bg-wait/10 aria-pressed:shadow-[inset_0_0_0_1px_var(--color-wait)]">
                  <span className="font-medium">{CAUSE_INFO[cause].action}</span>
                  <span className="mt-1 block text-sm text-soft">{CAUSE_INFO[cause].description}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
        <Diagnosis state={state} busy={busy} act={act} />
      </div>

      <Log state={state} />
    </div>
  );
}

function status(state: WorkspaceState | null): string {
  if (!state?.counts.accepted) return "Send messages, break something, then ask for a diagnosis.";
  const parts: string[] = [];
  const retrying = state.messages.filter((m) => m.state === "pending" && m.attempts > 0).length;
  if (retrying && !state.paused) parts.push(`${retrying} message${retrying > 1 ? "s are" : " is"} being retried.`);
  if (state.counts.attention) parts.push(`${state.counts.attention} set aside after ten attempts, ready to be sent again.`);
  if (state.paused) parts.push("Paused: one probe every two seconds until the destination recovers.");
  if (state.heldTypes.length) parts.push(`Holding ${state.heldTypes.join(", ")} until the destination is repaired.`);
  if (state.restarts) parts.push(`Relay killed ${state.restarts} time${state.restarts > 1 ? "s" : ""}.`);
  if (state.duplicates) parts.push(`${state.duplicates} duplicate${state.duplicates > 1 ? "s" : ""} ignored by the destination.`);
  return parts.join(" ") || "Every message is delivered or on its way.";
}

function Diagnosis({ state, busy, act }: Pick<ReturnType<typeof useWorkspace>, "state" | "busy" | "act">) {
  const d = state?.diagnosis;
  const failures = state?.attempts.filter((a) => !passed(a)).length ?? 0;
  const running = busy === "diagnosis";
  return (
    <section aria-label="Diagnosis" className="flex flex-col self-start lg:sticky lg:top-24 border border-line bg-panel p-5">
      <h2 className="text-2xl">Diagnosis</h2>
      <div aria-live="polite" className="mt-4 flex-1">
        {running ? <p className="flex items-center gap-2 text-soft"><LoaderCircle className="size-4 animate-spin" />Reading the delivery log…</p>
          : d ? (
            <>
              <p className="text-lg font-medium">{CAUSE_INFO[d.cause].label}</p>
              <p className="mt-2 text-soft">{d.summary}</p>
              <ul className="mt-5 border-t border-line">
                {d.evidence.map((e) => (
                  <li key={e.attempt + e.why} className="flex gap-3 border-b border-line py-2 text-sm">
                    <span className="tag pt-0.5">{e.attempt}</span><span className="min-w-0 break-words">{e.why}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-sm text-faint">{d.notice ?? `Answered by ${d.model}. It can be wrong: check the attempts it cites.`}</p>
            </>
          ) : <p className="text-soft">{failures ? "Deliveries are failing. Ask for the cause." : "No recent failures to explain."}</p>}
      </div>
      <div className="mt-6 grid gap-2">
        {d && !running && d.cause !== "undetermined" && (
          <Button disabled={busy !== null || d.fixed} onClick={() => act("fix")}>{d.fixed ? "Fix applied" : CAUSE_INFO[d.cause].fix}</Button>
        )}
        <Button variant={d && d.cause !== "undetermined" ? "outline" : "default"}
          disabled={busy !== null || failures === 0 || state?.diagnosesLeft === 0} onClick={() => act("diagnosis")}>
          {d ? "Diagnose again" : "Find the cause"}
        </Button>
        {state && <p className="text-center text-xs text-faint">{state.diagnosesLeft} diagnoses left in this workspace</p>}
      </div>
    </section>
  );
}

function Log({ state }: { state: WorkspaceState | null }) {
  const attempts = [...(state?.attempts ?? [])].reverse().slice(0, 16);
  return (
    <section className="mt-12">
      <h2 className="text-2xl">Delivery log</h2>
      {attempts.length === 0 ? <p className="mt-4 text-soft">Attempts appear here once you send messages.</p> : (
        <div className="mt-5 overflow-x-auto border border-line" tabIndex={0} role="region" aria-label="Delivery log, scrollable">
          <table className="w-full min-w-[44rem] text-left font-mono text-[0.8125rem]">
            <thead className="text-faint"><tr className="border-b border-line">
              {["Attempt", "Event", "Size", "Result", "Time", "Response"].map((h) => <th key={h} className="px-4 py-2.5 font-normal">{h}</th>)}
            </tr></thead>
            <tbody>
              {attempts.map((a) => (
                <tr key={a.n} className="border-b border-line last:border-0">
                  <td className="px-4 py-2 text-faint">a{a.n}</td>
                  <td className="px-4 py-2">{a.type}</td>
                  <td className="px-4 py-2 tabular-nums">{Math.round(a.bytes / 1024)} KB</td>
                  <td className={`px-4 py-2 ${passed(a) ? "text-ok" : "text-bad"}`}>{a.status ?? "timeout"}</td>
                  <td className="px-4 py-2 tabular-nums">{a.durationMs} ms</td>
                  <td className="max-w-80 truncate px-4 py-2 text-soft" title={a.body}>{a.body || "no response"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
