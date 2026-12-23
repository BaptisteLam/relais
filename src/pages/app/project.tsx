import { Check, RotateCcw, Search, Send } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Board, type BoardState } from "@/components/board.tsx";
import { Health } from "@/components/health.tsx";
import { EventState } from "@/components/event-state.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { Field, Input } from "@/components/ui/input.tsx";
import { Code } from "@/components/ui/copy.tsx";
import type { ProjectState } from "@/lib/platform-types.ts";
import { fullDate, request, useAction, useApi, when } from "@/lib/platform.ts";
import { Link, navigate } from "@/lib/router.tsx";
import { HANDLER, sendSnippet } from "@/lib/snippets.ts";
import { ActiveSettings, DiagnosisPanel } from "./diagnosis.tsx";
import { EndpointForm, KeyForm } from "./settings.tsx";
import { Loading, Problem } from "./shared.tsx";

const FILTERS = [["", "All"], ["pending", "Waiting"], ["delivered", "Delivered"], ["attention", "Set aside"]] as const;

export function ProjectHeader({ project, tab }: { project: ProjectState["project"]; tab: "activity" | "settings" }) {
  const base = `/app/projects/${project.id}`;
  return (
    <>
      <p className="text-sm text-faint"><Link href="/app" className="hover:text-ink">Projects</Link>{project.owner && `, shared by ${project.owner}`}</p>
      <h1 className="mt-2 text-4xl break-words">{project.name}</h1>
      <nav aria-label="Project" className="mt-6 flex gap-6 border-b border-line text-sm">
        {([["activity", "Activity", base], ["settings", "Settings", `${base}/settings`]] as const).map(([id, name, href]) => (
          <Link key={id} href={href} aria-current={tab === id ? "page" : undefined}
            className="-mb-px border-b border-transparent py-3 text-soft hover:text-ink aria-[current=page]:border-ink aria-[current=page]:text-ink">{name}</Link>
        ))}
      </nav>
    </>
  );
}

function toBoard({ board, counts }: ProjectState): BoardState {
  const { pending, retrying, delivered, attention } = counts;
  return { messages: board, counts: { pending: pending + retrying, in_flight: 0, delivered, attention, accepted: pending + retrying + delivered + attention } };
}

export function ProjectPage({ id }: { id: string }) {
  const [filter, setFilter] = useState("");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [testing, setTesting] = useState(false);
  useEffect(() => { const wait = setTimeout(() => { setSearch(typed.trim()); setPages([]); }, 300); return () => clearTimeout(wait); }, [typed]);
  const [pages, setPages] = useState<number[]>([]);
  const before = pages.at(-1);
  const query = new URLSearchParams({ ...(filter && { state: filter }), ...(search && { search }), ...(before && { before: String(before) }) }).toString();
  const { data, error, reload } = useApi<ProjectState>(`/projects/${id}${query && `?${query}`}`, 2000);
  // Changing the filter loads another path: keep showing the page meanwhile.
  const [shown, setShown] = useState<ProjectState | null>(null);
  if (data && data !== shown) setShown(data);
  const state = data ?? shown;
  const { busy, error: failed, run } = useAction();
  if (!state || state.project.id !== id) return error ? <Problem error={error} retry={reload} /> : <Loading />;
  if (error?.status === 404) return <Problem error={error} retry={reload} />;

  const { counts, endpoint } = state;
  const total = counts.pending + counts.retrying + counts.delivered + counts.attention;
  const ready = endpoint?.verified && state.keys.length > 0 && total > 0;
  const act = (path: string) => run(async () => { await request("POST", `/projects/${id}${path}`); reload(); });
  return (
    <div className="shell py-10">
      <ProjectHeader project={state.project} tab="activity" />
      {!ready && <Setup state={state} reload={reload} />}
      <ActiveSettings state={state} reload={reload} />

      <div className="mt-10 flex flex-wrap items-center gap-3">
        <p role="status" className="mr-auto text-sm text-soft">
          {failed ? <span className="text-bad">{failed}</span> : error ? <span className="text-wait">Can't refresh right now. Trying again.</span>
            : endpoint && !endpoint.verified && total > 0 ? "Events are held until your endpoint is verified."
            : state.controls.paused ? "Deliveries are paused. Relais tries one event a minute."
            : counts.attention ? `${counts.attention} set aside after a day of retries. Fix your endpoint, then send them again.`
            : state.held > 0 ? `${state.held.toLocaleString("en")} held until you undo the setting above.`
            : counts.retrying ? `${counts.retrying} being retried.` : total ? "Every event is delivered or on its way." : "No events yet."}
        </p>
        {counts.attention > 0 && <Button size="sm" disabled={busy} onClick={() => act("/replay")}><RotateCcw />Send them again</Button>}
        <Button size="sm" variant="outline" disabled={busy || !endpoint} onClick={() => setTesting(true)}><Send />Send a test event</Button>
      </div>
      <TestEvent projectId={id} open={testing} onOpenChange={setTesting} onSent={reload} />
      <div className="mt-5"><Board state={toBoard(state)} /></div>
      <dl className="mt-px grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-4">
        {([["Delivered", counts.delivered], ["Waiting", counts.pending], ["Retrying", counts.retrying, "text-wait"], ["Set aside", counts.attention, "text-bad"]] as const).map(([name, value, tone]) => (
          <div key={name} className="flex flex-col-reverse bg-ground px-4 py-3">
            <dt className="text-xs text-soft">{name}</dt><dd className={`digits text-4xl ${value && tone ? tone : ""}`}>{value.toLocaleString("en")}</dd>
          </div>
        ))}
      </dl>

      <DiagnosisPanel state={state} reload={reload} />
      {total > 0 && <Health hours={state.health} />}
      {total > 0 && !state.alert && <p className="mt-5 text-sm text-soft">Nobody is told when deliveries fail. <Link href={`/app/projects/${id}/settings#alerts`} className="link text-ink">Add an alert</Link></p>}

      <section className="mt-14">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="mr-auto text-2xl">Events</h2>
          <div className="relative w-full sm:w-64"><Search aria-hidden="true" className="absolute top-3 left-3 size-4 text-faint" />
            <Input type="search" aria-label="Search events by type or id" placeholder="Type or event id" value={typed} onChange={(e) => setTyped(e.target.value)} className="pl-9" /></div>
          <div role="group" aria-label="Filter events" className="flex flex-wrap gap-1">
            {FILTERS.map(([value, name]) => (
              <button key={name} aria-pressed={filter === value} onClick={() => { setFilter(value); setPages([]); }}
                className="h-9 rounded-full px-4 text-sm text-soft hover:text-ink aria-pressed:bg-raised aria-pressed:text-ink">{name}</button>
            ))}
          </div>
        </div>
        {state.events.length === 0 ? <p className="mt-5 border border-line px-4 py-10 text-center text-soft">{total ? (search ? `No event has “${search}” in its type, or this id.` : "No events match this filter.") : "Events appear here a moment after your app sends them."}</p> : (
          <div className="mt-5 overflow-x-auto border border-line" tabIndex={0} role="region" aria-label="Events, scrollable">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="text-faint"><tr className="border-b border-line">{["Status", "Type", "Event", "Tries", "Received"].map((h) => <th key={h} className="px-4 py-2.5 font-normal">{h}</th>)}</tr></thead>
              <tbody>
                {state.events.map((e) => (
                  <tr key={e.id} onClick={() => navigate(`/app/projects/${id}/events/${e.id}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-panel">
                    <td className="px-4 py-2.5"><EventState event={e} /></td>
                    <td className="max-w-60 truncate px-4 py-2.5">{e.type}</td>
                    <td className="px-4 py-2.5 font-mono text-[0.8125rem]"><Link href={`/app/projects/${id}/events/${e.id}`} onClick={(x) => x.stopPropagation()} className="underline decoration-line-strong underline-offset-4 hover:decoration-ink">{e.id.slice(0, 16)}…</Link></td>
                    <td className="px-4 py-2.5 tabular-nums">{e.attempts}</td>
                    <td className="px-4 py-2.5 text-soft" title={fullDate(e.createdAt)}>{when(e.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(pages.length > 0 || state.events.length === 50) && (
          <div className="mt-4 flex justify-end gap-2">
            <Button size="sm" variant="outline" disabled={pages.length === 0} onClick={() => setPages(pages.slice(0, -1))}>Newer</Button>
            <Button size="sm" variant="outline" disabled={state.events.length < 50} onClick={() => setPages([...pages, state.events.at(-1)!.seq])}>Older</Button>
          </div>
        )}
      </section>
    </div>
  );
}

/** Sends an event of the person's choice, to try their endpoint without leaving the page. */
function TestEvent({ projectId, open, onOpenChange, onSent }: { projectId: string; open: boolean; onOpenChange: (open: boolean) => void; onSent: () => void }) {
  const [type, setType] = useState("order.paid");
  const [text, setText] = useState('{\n  "order": 1042\n}');
  const { busy, error, run } = useAction();
  const send = () => run(async () => {
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new Error("The data isn't valid JSON."); }
    await request("POST", `/projects/${projectId}/test`, { type, data });
    onSent();
    onOpenChange(false);
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Send a test event" description="It's delivered to your endpoint like any other, and counts in your month.">
      <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <Field label="Type" value={type} required maxLength={100} onChange={(e) => setType(e.target.value)} autoComplete="off" spellCheck={false} />
        <div className="grid gap-2"><label htmlFor="test-data" className="text-sm font-medium">Data</label>
          <textarea id="test-data" value={text} onChange={(e) => setText(e.target.value)} rows={7} spellCheck={false}
            className="w-full resize-y rounded-md border border-line-strong bg-ground p-3 font-mono text-base text-ink sm:text-[0.8125rem]" /></div>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <Button type="submit" disabled={busy || !type}>{busy ? "Sending…" : "Send event"}</Button>
      </form>
    </Dialog>
  );
}

/** The four things a new project needs. Only the next one is open. */
function Setup({ state, reload }: { state: ProjectState; reload: () => void }) {
  const { endpoint, keys, counts, project } = state;
  const verify = useAction();
  const [key, setKey] = useState<string | null>(null);
  const check = () => verify.run(async () => {
    const result = await request<{ ok: boolean; reason: string }>("POST", `/projects/${project.id}/verify`);
    reload();
    if (!result.ok) throw new Error(result.reason);
  });
  const { curl } = sendSnippet(window.location.origin, key ?? undefined);
  const steps: { title: string; done: boolean; body: ReactNode }[] = [
    { title: "Add your endpoint", done: !!endpoint, body: <EndpointForm projectId={project.id} onSaved={reload} /> },
    {
      title: "Prove it's yours", done: !!endpoint?.verified, body: (
        <div className="grid gap-4">
          <p className="text-sm text-soft">We send <span className="break-all text-ink">{endpoint?.url}</span> a random challenge. Answer with it, so nobody can point Relais at someone else's server.</p>
          <Code text={HANDLER} label="Copy the handler" />
          {verify.error && <p role="alert" className="text-sm text-bad">{verify.error}</p>}
          <div className="flex flex-wrap gap-3"><Button disabled={verify.busy} onClick={check}>{verify.busy ? "Checking…" : "Verify endpoint"}</Button>
            <Button variant="ghost" asChild><Link href={`/app/projects/${project.id}/settings`}>Change address</Link></Button></div>
        </div>
      ),
    },
    { title: "Create an API key", done: keys.length > 0, body: <KeyForm projectId={project.id} onCreated={(secret) => { setKey(secret); reload(); }} /> },
    {
      title: "Send your first event", done: counts.pending + counts.retrying + counts.delivered + counts.attention > 0, body: (
        <div className="grid gap-3">
          {key && <p className="text-sm text-wait">Copy this now: the key inside won't be shown again.</p>}
          <Code text={curl} label="Copy the command" />
        </div>
      ),
    },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <ol className="mt-8 border border-line bg-panel">
      {steps.map((step, i) => (
        <li key={step.title} aria-current={i === next ? "step" : undefined} className="flex gap-4 border-b border-line p-5 last:border-0">
          <span className={`grid size-7 shrink-0 place-items-center rounded-full border text-sm tabular-nums ${step.done ? "border-ok text-ok" : i === next ? "border-ink" : "border-line-strong text-faint"}`}>
            {step.done ? <Check aria-label="Done" className="size-4" /> : i + 1}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className={`text-base leading-7 font-medium tracking-tight ${i === next ? "" : "text-soft"}`}>{step.title}</h2>
            {i === next && <div className="mt-4">{step.body}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}
