import { ArrowRight, Plus } from "lucide-react";
import { useState } from "react";
import { Health } from "@/components/health.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog } from "@/components/ui/dialog.tsx";
import { Field } from "@/components/ui/input.tsx";
import type { Me, ProjectHealth, ProjectListItem, ProjectSummary } from "@/lib/platform-types.ts";
import { request, useAction, useApi, when } from "@/lib/platform.ts";
import { Link, navigate } from "@/lib/router.tsx";
import { Loading, Problem } from "./shared.tsx";

export function UsageBar({ me }: { me: Me }) {
  const share = Math.min(1, me.used / me.plan.events);
  const filled = me.used === 0 ? 0 : Math.max(1, Math.round(share * 40));
  return (
    <div>
      <p className="flex flex-wrap justify-between gap-x-4 text-sm"><span>Events this month</span>
        <span className="text-soft tabular-nums">{me.used.toLocaleString("en")} of {me.plan.events.toLocaleString("en")}</span></p>
      <div role="meter" aria-label="Events this month" aria-valuemin={0} aria-valuemax={me.plan.events} aria-valuenow={me.used} className="mt-3 grid h-5 grid-cols-[repeat(40,minmax(0,1fr))] gap-[3px]">
        {Array.from({ length: 40 }, (_, i) => <span key={i} className={i < filled ? (share >= 0.9 ? "bg-wait" : "bg-ok") : "bg-raised"} />)}
      </div>
      {share >= 1 && <p className="mt-3 text-sm text-wait">New events are refused until the 1st. The ones already accepted are still delivered.{me.planId !== "team" && <> <Link href="/app/billing" className="underline underline-offset-4">Get more events</Link></>}</p>}
      <p className="mt-5 flex flex-wrap justify-between gap-x-4 text-sm"><span>AI diagnoses this month</span>
        <span className="text-soft tabular-nums">{me.ai.ready ? `${me.ai.used} of ${me.plan.diagnoses}` : "Not switched on yet"}</span></p>
      {!me.ai.ready && <p className="mt-1 text-sm text-faint">Simple rules answer for now. They're not counted.</p>}
      {me.ai.ready && me.ai.used >= me.plan.diagnoses && <p className="mt-1 text-sm text-faint">Simple rules answer until the 1st.</p>}
    </div>
  );
}

function condition(h: ProjectHealth | null): [string, string] {
  if (!h) return ["Can't read its state right now", "text-wait"];
  if (!h.ready) return ["Setup not finished", "text-faint"];
  if (h.attention) return [`${h.attention.toLocaleString("en")} set aside`, "text-bad"];
  if (h.retrying) return [`${h.retrying.toLocaleString("en")} being retried`, "text-wait"];
  return ["Delivering", "text-ok"];
}

export function Projects({ me }: { me: Me }) {
  const { data, error, reload } = useApi<ProjectListItem[]>("/projects", 15_000);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const action = useAction();
  if (!data) return error ? <Problem error={error} retry={reload} /> : <Loading />;
  const full = data.filter((p) => !p.owner).length >= me.plan.projects;
  const create = () => action.run(async () => navigate(`/app/projects/${(await request<ProjectSummary>("POST", "/projects", { name })).id}`));
  return (
    <div className="shell py-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl">Projects</h1>
        <Button disabled={full} onClick={() => setOpen(true)}><Plus />New project</Button>
      </div>
      <p className="mt-3 text-soft">{full ? <>You're using all {me.plan.projects} projects of the {me.plan.name} plan.{me.planId !== "team" && <> <Link href="/app/billing" className="text-ink underline underline-offset-4">See larger plans</Link></>}</> : "One project per app that sends webhooks."}</p>
      {data.length === 0 ? (
        <div className="mt-10 border border-dashed border-line-strong px-6 py-20 text-center">
          <h2 className="text-2xl">Create your first project</h2>
          <p className="mx-auto mt-3 max-w-md text-soft">You'll connect an endpoint, get an API key and send a test event.</p>
          <Button className="mt-7" onClick={() => setOpen(true)}>New project</Button>
        </div>
      ) : (
        <ul className="mt-8 border-t border-line">
          {data.map((p) => (
            <li key={p.id}><Link href={`/app/projects/${p.id}`} className="group flex items-center gap-x-8 gap-y-4 border-b border-line px-2 py-5 transition-colors hover:bg-panel">
              <span className="min-w-0 flex-1"><span className="block truncate text-lg font-medium">{p.name}</span>
                <span className="text-sm text-faint">{p.owner ? `Shared by ${p.owner}` : `Created ${when(p.createdAt)}`}</span></span>
              {p.health && <span className="max-md:hidden"><Health small hours={p.health.hours} /></span>}
              <span className={`text-right text-sm sm:w-40 ${condition(p.health)[1]}`}>{condition(p.health)[0]}</span>
              <ArrowRight className="size-4 text-faint transition-transform group-hover:translate-x-1 group-hover:text-ink" />
            </Link></li>
          ))}
        </ul>
      )}
      <div className="mt-12 max-w-xl"><UsageBar me={me} /></div>
      <Dialog open={open} onOpenChange={setOpen} title="New project">
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <Field label="Project name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoFocus autoComplete="off" placeholder="Online shop" error={action.error} />
          <Button type="submit" disabled={action.busy || !name.trim()}>Create project</Button>
        </form>
      </Dialog>
    </div>
  );
}
