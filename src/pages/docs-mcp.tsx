import type { ReactNode } from "react";
import { McpSetup } from "@/components/mcp-setup.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Code } from "@/components/ui/copy.tsx";
import { describeAction, type Action } from "@/core/remedies.ts";
import { Link } from "@/lib/router.tsx";

const TOOLS = [
  ["list_projects", "Reads", "Your projects, and those a team shares with you."],
  ["get_project", "Reads", "Event counts, settings in force, the latest diagnosis and waiting suggestions."],
  ["list_events", "Reads", "Events, newest first, 50 at a time. Can be filtered by state."],
  ["get_event", "Reads", "One event's delivery tries, with what your endpoint replied."],
  ["diagnose", "Diagnoses", "Finds the likely cause of the failures of the last 24 hours, with its evidence."],
  ["propose_fix", "Suggests", "Records one change for a person to apply or dismiss."],
] as const;
const ACTIONS: Action[] = [{ kind: "pause" }, { kind: "hold", type: "invoice.created" }, { kind: "rate", perSecond: 5 }, { kind: "timeout" }, { kind: "resend" }];
const PROBLEMS = [
  ["401", "The token is missing, wrong or revoked. Create a new one in your account. A project's API key (rl_…) doesn't work here."],
  ["403", "The request came from another website. Connect from your agent, not from a web page."],
  ["429", "More than 60 requests in a minute with one token. Wait a minute."],
  ["Your client asks you to sign in", "Relais only accepts a token in a header for now. Clients that need an OAuth sign-in can't connect yet."],
] as const;

const Part = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section aria-labelledby={id} className="grid gap-x-16 gap-y-6 border-t border-line py-14 lg:grid-cols-[18rem_minmax(0,1fr)]">
    <h2 id={id} className="text-2xl">{title}</h2><div className="min-w-0 max-w-3xl">{children}</div>
  </section>
);

export function McpDocs() {
  return (
    <div className="shell py-16 sm:py-24">
      <h1 className="max-w-4xl text-[clamp(2.5rem,6vw,4.5rem)]">Let your agent investigate. <span className="text-faint">You apply the fix.</span></h1>
      <p className="mt-6 max-w-2xl text-lg text-soft">
        Relais has an MCP server, the standard way to give tools to an AI agent. Yours can read your deliveries, find why they fail and suggest a change. Only a signed-in person can apply it.
      </p>
      <div className="mt-14">
        <Part id="connect" title="Connect">
          <ol className="grid gap-8">
            <li><p className="mb-3">1. Create a token in your account.</p><Button variant="outline" asChild><Link href="/app/account">Open my account</Link></Button></li>
            <li className="min-w-0"><p className="mb-3">2. Add the server to your agent.</p><McpSetup /></li>
            <li className="min-w-0"><p className="mb-3">3. Ask it something.</p><Code label="Copy the question" text="Why are deliveries failing on my Relais project? Suggest a fix." /></li>
          </ol>
        </Part>
        <Part id="tools" title="The six tools">
          <dl className="border-t border-line">
            {TOOLS.map(([name, kind, text]) => (
              <div key={name} className="grid gap-x-6 gap-y-1 border-b border-line py-4 sm:grid-cols-[9rem_6rem_1fr]">
                <dt className="font-mono text-sm leading-6">{name}</dt><dd className={`text-sm leading-6 ${kind === "Reads" ? "text-faint" : "text-ok"}`}>{kind}</dd><dd className="text-soft">{text}</dd>
              </div>
            ))}
          </dl>
        </Part>
        <Part id="changes" title="What it can suggest">
          <p className="text-soft">Five changes, and nothing else. Each waits on the project's page with the agent's reason.</p>
          <ul className="mt-6 border-t border-line">
            {ACTIONS.map((a) => { const { title, effect } = describeAction(a); return <li key={a.kind} className="border-b border-line py-4"><p>{title}</p><p className="mt-1 text-sm text-soft">{effect}</p></li>; })}
          </ul>
          <p className="mt-6 text-soft">The first four can be undone in one click. Events already sent again can't be called back.</p>
        </Part>
        <Part id="limits" title="What it can't do">
          <ul className="grid gap-4 text-soft">
            <li><strong className="font-medium text-ink">Apply a change.</strong> No tool does it, and its token is refused by the rest of the API.</li>
            <li><strong className="font-medium text-ink">Suggest a new endpoint address.</strong> An endpoint's reply could contain orders meant to trick an agent into sending your events elsewhere.</li>
            <li><strong className="font-medium text-ink">Read the body of your events.</strong> It sees their type, size and delivery tries. It does see what your endpoint replies, so don't put customer data in your replies.</li>
            <li><strong className="font-medium text-ink">See keys and secrets.</strong> No tool returns them.</li>
          </ul>
        </Part>
        <Part id="problems" title="If it doesn't connect">
          <dl className="border-t border-line">
            {PROBLEMS.map(([name, text]) => <div key={name} className="grid gap-x-6 gap-y-1 border-b border-line py-4 sm:grid-cols-[11rem_1fr]"><dt>{name}</dt><dd className="text-soft">{text}</dd></div>)}
          </dl>
        </Part>
      </div>
    </div>
  );
}
