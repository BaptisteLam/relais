import { Check, Search, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { activeActions, CAUSE_ADVICE, describeAction, type Action } from "@/core/remedies.ts";
import { modelName } from "@/core/types.ts";
import type { ProjectState } from "@/lib/platform-types.ts";
import { fullDate, request, useAction, when } from "@/lib/platform.ts";
import { Link } from "@/lib/router.tsx";

const NEEDED = 3;

/** Settings that differ from normal. They stay visible, so a hold is never forgotten. */
export function ActiveSettings({ state, reload }: { state: ProjectState; reload: () => void }) {
  const { busy, error, run } = useAction();
  const active = activeActions(state.controls);
  if (active.length === 0) return null;
  const undo = (action: Action) => run(async () => { await request("POST", `/projects/${state.project.id}/undo`, action); reload(); });
  return (
    <section aria-label="Settings in force" className="mt-8 border border-wait/40">
      <ul>
        {active.map((action) => {
          const { title, effect } = describeAction(action);
          return (
            <li key={JSON.stringify(action)} className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line px-4 py-3 last:border-0">
              <div className="min-w-0 flex-1 basis-64">
                <p className="break-words text-wait">{title}{action.kind === "hold" && state.held > 0 && active.filter((a) => a.kind === "hold").length === 1 && `: ${state.held.toLocaleString("en")} waiting`}</p>
                <p className="mt-0.5 text-sm text-soft">{effect}</p>
              </div>
              <Button size="sm" variant="outline" disabled={busy} aria-label={`Undo: ${title}`} onClick={() => undo(action)}><Undo2 />Undo</Button>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="px-4 pb-3 text-sm text-bad">{error}</p>}
    </section>
  );
}

export function DiagnosisPanel({ state, reload }: { state: ProjectState; reload: () => void }) {
  const base = `/projects/${state.project.id}`;
  const find = useAction();
  const answer = useAction();
  const { diagnosis: d, recentFailures } = state;
  const open = state.proposals.filter((p) => p.state === "open");
  const decided = state.proposals.filter((p) => p.state !== "open").slice(0, 3);
  if (!d && recentFailures === 0 && open.length === 0) return null;
  const ready = recentFailures >= NEEDED;
  const decide = (id: string, choice: "apply" | "dismiss") => answer.run(async () => {
    try { await request("POST", `${base}/proposals/${id}/${choice}`); } finally { reload(); }
  });

  return (
    <section className="mt-14">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-2xl">Why deliveries fail</h2>
        <Button size="sm" variant={d ? "outline" : "default"} disabled={find.busy || !ready}
          onClick={() => find.run(async () => { await request("POST", `${base}/diagnosis`); reload(); })}><Search />{find.busy ? "Reading the log…" : d ? "Diagnose again" : "Find the cause"}</Button>
      </div>
      {find.error && <p role="alert" className="mt-3 text-sm text-bad">{find.error}</p>}
      {!d && <p className="mt-3 max-w-2xl text-soft">
        {ready ? `${recentFailures.toLocaleString("en")} tries failed in the last 24 hours. The diagnosis reads those tries and what your endpoint replied, never the body of your events.`
          : `A diagnosis needs ${NEEDED} failed tries in the last 24 hours. There ${recentFailures === 1 ? "is 1" : `are ${recentFailures}`} so far.`}</p>}

      {d && (
        <div className="mt-5 grid border border-line lg:grid-cols-2">
          <div className="p-5 sm:p-6">
            <h3 className="text-2xl tracking-tight">{CAUSE_ADVICE[d.cause].label}</h3>
            <p className="mt-3 break-words text-soft">{d.summary}</p>
            <p className="mt-4">{CAUSE_ADVICE[d.cause].advice}</p>
            <p className="mt-5 text-sm text-faint"><span title={fullDate(d.at)}>{when(d.at)}</span>, by {d.engine === "rules" ? "simple rules, without AI" : `${modelName(d.model)}, an AI model`}. {d.notice} <Link href="/reliability" className="underline underline-offset-4 hover:text-ink">How often is it right?</Link></p>
          </div>
          <div className="border-line p-5 max-lg:border-t sm:p-6 lg:border-l">
            <h3 className="text-sm text-faint">The tries that show it</h3>
            <ul className="mt-3">
              {d.evidence.map((e) => (
                <li key={e.attempt} className="flex flex-wrap gap-x-4 gap-y-1 border-b border-line py-2.5 text-sm last:border-0">
                  <span className={`w-20 shrink-0 ${e.status !== null && e.status < 300 ? "text-ok" : "text-bad"}`}>{e.status ?? "No answer"}</span>
                  <span className="min-w-0 flex-1 basis-40 break-words">{e.eventId ? <Link href={`/app${base}/events/${e.eventId}`} className="underline decoration-line-strong underline-offset-4 hover:decoration-ink">{e.type}</Link> : e.type}<span className="block text-soft">{e.why}</span></span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {open.length > 0 && (
        <ul className="mt-5 grid gap-px border border-line bg-line" aria-label="Suggested changes">
          {open.map((p) => {
            const { title, effect } = describeAction(p.action);
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-8 gap-y-4 bg-panel p-5 sm:p-6">
                <div className="min-w-0 flex-1 basis-72">
                  <p className="text-sm text-faint">{p.source === "agent" ? `Suggested by an AI agent, with the token "${p.author}"` : "Suggested by the diagnosis"}</p>
                  <h3 className="mt-1 text-lg font-medium tracking-tight break-words">{title}</h3>
                  <p className="mt-1 text-soft">{effect}</p>
                  {p.source === "agent" && <p className="mt-3 border-l border-line-strong pl-3 text-sm break-words text-soft">{p.reason}</p>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" disabled={answer.busy} aria-label={`Apply: ${title}`} onClick={() => decide(p.id, "apply")}><Check />Apply</Button>
                  <Button size="sm" variant="ghost" disabled={answer.busy} aria-label={`Dismiss: ${title}`} onClick={() => decide(p.id, "dismiss")}>Dismiss</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {answer.error && <p role="alert" className="mt-3 text-sm text-bad">{answer.error}</p>}
      {decided.length > 0 && (
        <ul className="mt-4 grid gap-1 text-sm text-faint" aria-label="Past suggestions">
          {decided.map((p) => <li key={p.id} className="break-words">{describeAction(p.action).title}: {p.state} by {p.decidedBy} <span title={fullDate(p.decidedAt!)}>{when(p.decidedAt!)}</span></li>)}
        </ul>
      )}
    </section>
  );
}
