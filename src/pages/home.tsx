import { ArrowRight } from "lucide-react";
import { Counters } from "@/components/board.tsx";
import { Neon } from "@/components/neon.tsx";
import { CodeTabs } from "@/components/tabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { PLAN_IDS, PLANS } from "@/core/plans.ts";
import { modelName } from "@/core/types.ts";
import { model, rules } from "@/lib/reports.ts";
import { Link } from "@/lib/router.tsx";
import { sendSnippet } from "@/lib/snippets.ts";
import type { useWorkspace } from "@/lib/use-workspace.ts";

const STEPS = [
  ["Store", "The event is written to disk before the sender hears “received”."],
  ["Send", "Relais signs it and delivers it. No answer counts as a failure."],
  ["Retry", "Failures wait longer each time, for about a day, with some randomness so they don't all return at once."],
  ["Keep", "After the last try the event is set aside for a person. It is never dropped."],
];
const JOBS = [
  ["A paid order that must ship", "Your warehouse is down for an hour. The orders wait, then go out by themselves.", "order.paid"],
  ["A payment from Stripe", "Give Stripe a Relais address. If your server is restarting, the payment isn't missed.", "invoice.paid"],
  ["An AI job that takes ten minutes", "Your worker finishes when it finishes. The result reaches the app, even if the app was being deployed.", "report.ready"],
] as const;

export function Home({ state, busy, error, act }: ReturnType<typeof useWorkspace>) {
  const down = state?.fault != null;
  const live = !!state?.counts.accepted;
  const score = (model ?? rules).score;
  return (
    <>
      <section className="relative isolate">
        <Neon state={state} className="absolute inset-0 -z-10 h-full w-full" />
        <div className="hero-shade absolute inset-0 -z-10" />
        <div className="shell flex min-h-[min(calc(100svh-4rem),58rem)] flex-col pt-14 pb-6 sm:pt-20">
          <h1 className="max-w-4xl text-[clamp(2.75rem,6.4vw,5.5rem)]">Cut the wire. <br />Nothing gets lost.</h1>
          <p className="mt-6 max-w-lg text-lg text-pretty text-[#c6cbcb]">
            Relais delivers webhooks, the automatic messages one app sends another. When the other side breaks, it keeps every message, finds the cause and tries again.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button size="lg" disabled={busy !== null} onClick={() => act("messages")}>Send 100 messages</Button>
            {down
              ? <Button size="lg" variant="outline" disabled={busy !== null} onClick={() => act("restore")}>Reconnect the wire</Button>
              : <Button size="lg" variant="outline" disabled={busy !== null} onClick={() => act("fault", "outage")}>Cut the wire</Button>}
          </div>
          <div className="mt-auto pt-72 sm:pt-48">
            <p role="status" className="border border-b-0 border-line bg-ground px-4 py-2.5 text-sm text-soft">
              {error ? <span className="text-bad">{error}</span>
                : down ? live ? "The destination is down. Messages are stored and retried." : "The destination is down. Send messages and watch them wait."
                : live ? "Each tube is one of your messages, right now."
                : "Preview. Send messages and each tube becomes one of yours."}
            </p>
            <Counters state={state} />
          </div>
        </div>
      </section>

      <section className="shell py-28 sm:py-36">
        <h2 className="max-w-3xl text-4xl sm:text-6xl">Kill it at any point. The message survives.</h2>
        <ol className="mt-20 grid gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([name, text]) => (
            <li key={name} className="step pr-8">
              <span aria-hidden="true" className="tube block" />
              <h3 className="mt-7 text-2xl">{name}</h3>
              <p className="mt-2 text-soft">{text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-14 max-w-2xl text-soft">
          After a crash, a message can arrive twice. It carries a unique id, so your app can recognise the second copy and ignore it.
        </p>
      </section>

      <section className="border-t border-line">
        <div className="shell grid items-center gap-x-20 gap-y-14 py-28 sm:py-36 lg:grid-cols-2">
          <div>
            <h2 className="text-4xl sm:text-6xl">It tells you why. You decide what to do.</h2>
            <p className="mt-7 max-w-lg text-lg text-soft">
              A diagnosis reads the delivery log, names one cause and points to the tries that prove it. If the log can't settle it, the right answer is “undetermined”. Nothing changes until you approve the fix.
            </p>
            <Button asChild size="lg" className="mt-9"><Link href="/console">Break something <ArrowRight /></Link></Button>
          </div>
          <div>
            <div aria-hidden="true" className="grid grid-cols-10 gap-2">
              {Array.from({ length: score.total }, (_, i) => <span key={i} className="lamp aspect-square" data-on={i < score.correct ? "ok" : "bad"} style={{ "--i": i } as React.CSSProperties} />)}
            </div>
            <p className="mt-8 flex items-baseline gap-4"><span className="digits text-7xl">{score.correct}/{score.total}</span></p>
            <p className="mt-3 max-w-md text-soft">
              {model
                ? `causes named correctly by ${modelName(model.model)}, on failures it was never tuned on. Simple rules get ${rules.score.correct}.`
                : "causes named correctly by simple rules, without any AI. That is the score a model has to beat, and it hasn't been measured yet."}
            </p>
            <Link href="/reliability" className="link mt-5 inline-block py-1">See every case and every mistake</Link>
          </div>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="shell py-28 sm:py-36">
          <h2 className="max-w-3xl text-4xl sm:text-6xl">For messages someone is waiting on.</h2>
          <ul className="mt-16 border-t border-line">
            {JOBS.map(([name, text, type]) => (
              <li key={name} className="grid gap-x-10 gap-y-2 border-b border-line py-8 md:grid-cols-[1fr_1.2fr_9rem]">
                <h3 className="text-xl">{name}</h3><p className="text-soft">{text}</p><code className="font-mono text-sm leading-6 text-ok md:text-right">{type}</code>
              </li>
            ))}
          </ul>
          <Link href="/use-cases" className="link mt-8 inline-block py-1">See all the use cases, and when not to use it</Link>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="shell grid gap-x-20 gap-y-12 py-28 sm:py-36 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <h2 className="text-4xl sm:text-6xl">One request to send.</h2>
            <p className="mt-7 max-w-md text-lg text-soft">No library to install. Your endpoint checks the signature with any Standard Webhooks library, or twenty lines of code.</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Button asChild size="lg"><Link href="/app">Start free</Link></Button>
              <Button asChild size="lg" variant="outline"><Link href="/docs">Read the docs</Link></Button>
            </div>
          </div>
          <CodeTabs code={sendSnippet(window.location.origin)} label="Copy the request" />
        </div>
      </section>

      <section className="border-t border-line">
        <div className="shell grid gap-x-20 gap-y-14 py-28 sm:py-36 lg:grid-cols-2">
          <div>
            <h2 className="text-4xl">Your AI agent can investigate.</h2>
            <p className="mt-5 max-w-lg text-soft">Connect Claude Code or another agent with MCP. It can read deliveries, run a diagnosis and suggest a fix. It has no tool to apply one.</p>
            <Link href="/docs/mcp" className="link mt-6 inline-block py-1">Connect an agent</Link>
          </div>
          <div>
            <h2 className="text-4xl">Free until it matters.</h2>
            <dl className="mt-6 border-t border-line">
              {PLAN_IDS.map((id) => (
                <div key={id} className="flex items-baseline justify-between gap-4 border-b border-line py-4">
                  <dt>{PLANS[id].name}</dt><dd className="ml-auto text-soft">{PLANS[id].events.toLocaleString("en")} events a month</dd><dd className="digits w-16 text-right text-2xl">€{PLANS[id].price}</dd>
                </div>
              ))}
            </dl>
            <Link href="/pricing" className="link mt-6 inline-block py-1">Compare the plans</Link>
          </div>
        </div>
      </section>
    </>
  );
}
