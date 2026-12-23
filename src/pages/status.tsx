import { Heading } from "@/components/doc.tsx";
import type { Part, PartReport, StatusReport } from "@/core/uptime.ts";
import { fullDate, useApi, when } from "@/lib/platform.ts";
import { Button } from "@/components/ui/button.tsx";

const NAMES: Record<Part, [string, string]> = {
  accounts: ["Accounts", "Reads the database of accounts and projects."],
  delivery: ["Storing and delivering", "Stores an event, signs it, delivers it, then asks the receiver whether it arrived."],
};
/** Two checks missed in a row: the latest result says nothing about now. */
const STALE_MS = 11 * 60_000;
/** Never rounds up to a perfect score. */
const percent = (p: PartReport) => (p.passed === p.expected ? "100" : (Math.floor((p.passed / p.expected) * 10_000) / 100).toFixed(2));

export function Status() {
  const { data, error, reload } = useApi<StatusReport>("/status", 60_000);
  const stale = !!data && data.now - data.checkedAt > STALE_MS;
  const good = !!data && !stale && data.parts.every((p) => p.ok);
  const headline = !data ? (error ? "The status can't be read." : "Checking…") : stale ? "No recent measurement." : good ? "Everything we measure works." : "Something isn't working.";
  return (
    <div className="shell py-16 sm:py-24">
      <span aria-hidden="true" className="status-tube mb-10 block" data-s={!data ? "none" : stale ? "wait" : good ? "ok" : "bad"} />
      <Heading lead={data ? <span title={fullDate(data.checkedAt)}>Last check {when(data.checkedAt)}. Measured since {fullDate(data.since)}.</span>
        : error ? "Either the service is down, or your connection is." : "One moment."}>{headline}</Heading>
      {error && !data && <Button className="mt-8" onClick={reload}>Try again</Button>}
      {data?.parts.map((p) => (
        <section key={p.part} className="mt-14 border-t border-line pt-8">
          <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
            <div><h2 className="text-2xl">{NAMES[p.part][0]}</h2><p className="mt-1.5 text-soft">{NAMES[p.part][1]}</p></div>
            <p className="text-right"><span className="digits text-5xl">{percent(p)}%</span><span className="mt-1 block text-sm text-faint">{p.passed.toLocaleString("en")} of {p.expected.toLocaleString("en")} checks passed. Last: {p.ok ? `${p.ms} ms` : "failed"}</span></p>
          </div>
          <ol aria-label="Last 30 days" className="mt-8 flex h-20 gap-1 sm:gap-2">
            {p.days.map((d, i) => {
              const text = d ? `${new Date(d.day).toLocaleDateString("en", { day: "numeric", month: "short", timeZone: "UTC" })}: ${d.passed} of ${d.expected} checks passed` : "Not measured yet";
              return <li key={i} title={text} className="day flex-1" data-s={!d ? "none" : d.passed === d.expected ? "ok" : d.passed / d.expected > 0.95 ? "wait" : "bad"}><span className="sr-only">{text}</span></li>;
            })}
          </ol>
          <p className="mt-3 flex justify-between text-sm text-faint"><span>30 days ago</span><span>Today</span></p>
        </section>
      ))}
      <section className="mt-20 max-w-2xl border-t border-line pt-10">
        <h2 className="text-2xl">How to read this</h2>
        <ul className="mt-5 grid gap-3 text-soft">
          <li>Relais does a real delivery every five minutes and counts the result. Nothing here is typed by hand.</li>
          <li>A check that didn't run counts as failed, so a silent monitor can't look healthy.</li>
          <li>The monitor runs on Cloudflare, like the service. It can't see a problem between you and Cloudflare.</li>
          <li>The AI model isn't checked, because each question uses up its free daily allowance. When it doesn't answer, simple rules do.</li>
        </ul>
      </section>
    </div>
  );
}
