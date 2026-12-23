import { ArrowRight } from "lucide-react";
import { Board, Counters } from "@/components/board.tsx";
import { Button } from "@/components/ui/button.tsx";
import { modelName } from "@/core/types.ts";
import { model, rules } from "@/lib/reports.ts";
import { Link } from "@/lib/router.tsx";
import type { useWorkspace } from "@/lib/use-workspace.ts";

const STEPS = [
  ["Store", "The message is written to disk before the sender hears “received”."],
  ["Send", "The relay signs it and delivers it. No answer counts as a failure."],
  ["Retry", "Failures wait longer each time, with some randomness so they don't all return at once."],
  ["Keep", "After ten attempts the message is set aside for a person. It is never dropped."],
];

export function Home({ state, busy, error, act }: ReturnType<typeof useWorkspace>) {
  const down = state?.fault != null;
  return (
    <>
      <section className="shell pt-16 pb-24 sm:pt-24">
        <h1 className="max-w-4xl text-[clamp(2.75rem,7vw,5.25rem)]">
          Break this relay. <span className="text-faint">Your messages still arrive.</span>
        </h1>
        <p className="mt-6 max-w-xl text-lg text-soft">
          Relais delivers webhooks, the automatic messages one site sends another when something happens, such as a payment.
          Send some, cut the destination, and watch what happens to them.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button size="lg" disabled={busy !== null} onClick={() => act("messages")}>Send 100 messages</Button>
          {down
            ? <Button size="lg" variant="outline" disabled={busy !== null} onClick={() => act("restore")}>Bring the destination back</Button>
            : <Button size="lg" variant="outline" disabled={busy !== null} onClick={() => act("fault", "outage")}>Cut the destination</Button>}
        </div>
        <p role="status" className="mt-4 min-h-6 text-sm text-soft">
          {error ? <span className="text-bad">{error}</span>
            : down ? "The destination is failing. New messages are stored and retried."
            : state?.counts.accepted ? "The destination is healthy." : "Nothing sent yet."}
        </p>
        <div className="mt-8"><Board state={state} /></div>
        <div className="mt-px"><Counters state={state} /></div>
      </section>

      <section className="border-t border-line">
        <div className="shell py-24">
          <h2 className="max-w-3xl text-4xl sm:text-5xl">
            Four steps for every message. <span className="text-faint">Killing the relay between any two loses nothing.</span>
          </h2>
          <ol className="mt-14 grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([name, text], i) => (
              <li key={name} className="bg-ground p-6">
                <span className="tag">{i + 1}</span>
                <h3 className="mt-10 text-xl">{name}</h3>
                <p className="mt-2 text-soft">{text}</p>
              </li>
            ))}
          </ol>
          <p className="mt-6 max-w-2xl text-soft">
            A message can arrive twice after a crash. It carries a unique id, so the destination recognises the second copy and ignores it.
          </p>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="shell grid gap-12 py-24 lg:grid-cols-2">
          <div>
            <h2 className="text-4xl sm:text-5xl">It tells you why. <span className="text-faint">You decide what to do.</span></h2>
            <p className="mt-6 max-w-lg text-soft">
              When deliveries fail, a diagnosis reads the log, names a cause and points to the attempts that prove it.
              When the log isn't conclusive, it should say so. Nothing changes until you approve the fix.
            </p>
            <Button asChild size="lg" className="mt-8"><Link href="/console">Open the console <ArrowRight /></Link></Button>
          </div>
          <div className="border border-line bg-panel p-6 sm:p-8">
            <p className="text-6xl tracking-tighter tabular-nums">
              {(model ?? rules).score.correct}<span className="text-faint">/{(model ?? rules).score.total}</span>
            </p>
            <p className="mt-4 max-w-md text-soft">
              {model
                ? `causes named correctly by ${modelName(model.model)} on failures it was never tuned on. Simple rules get ${rules.score.correct}.`
                : "causes named correctly by simple rules, without any AI. That is the score a model has to beat, and it hasn't been measured yet."}
            </p>
            <Link href="/reliability" className="mt-6 inline-block py-1 underline decoration-line-strong underline-offset-4 hover:decoration-ink">
              See every case and every mistake
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
