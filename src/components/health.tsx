import type { HealthHour } from "@/core/outbox.ts";

const clock = (at: number) => new Date(at).toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** The last 24 hours of delivery tries. Failures stand on top of successes, one column per hour. */
export function Health({ hours, small = false }: { hours: HealthHour[]; small?: boolean }) {
  const ok = hours.reduce((n, h) => n + h.ok, 0), failed = hours.reduce((n, h) => n + h.failed, 0), total = ok + failed;
  const top = Math.max(1, ...hours.map((h) => h.ok + h.failed));
  const ms = total ? Math.round(hours.reduce((n, h) => n + h.ms * (h.ok + h.failed), 0) / total) : 0;
  const rate = total ? (failed ? Math.min(99.9, Math.floor((ok / total) * 1000) / 10) : 100) : null;
  const label = total ? `${rate}% of ${total.toLocaleString("en")} tries succeeded in the last 24 hours.` : "No tries in the last 24 hours.";
  const bars = (
    <div role="img" aria-label={label} className={`flex items-end gap-[3px] ${small ? "h-8 w-36" : "h-28"}`}>
      {hours.map((h) => {
        const n = h.ok + h.failed;
        return (
          <span key={h.at} title={`${clock(h.at)}: ${h.ok} succeeded, ${h.failed} failed${n ? `, ${h.ms} ms on average` : ""}`} className="flex h-full flex-1 flex-col justify-end gap-px">
            {h.failed > 0 && <span className="min-h-[3px] bg-bad" style={{ height: `${(h.failed / top) * 100}%` }} />}
            {h.ok > 0 && <span className="min-h-[3px] bg-ok" style={{ height: `${(h.ok / top) * 100}%` }} />}
            {n === 0 && <span className="h-[3px] bg-raised" />}
          </span>
        );
      })}
    </div>
  );
  if (small) return bars;
  return (
    <section className="mt-14">
      <h2 className="text-2xl">Last 24 hours</h2>
      <div className="mt-5 grid gap-px border border-line bg-line lg:grid-cols-[1fr_16rem]">
        <div className="bg-ground p-4 sm:p-5">{bars}
          <p className="mt-3 flex justify-between text-xs text-faint"><span>{clock(hours[0]!.at)}</span><span className="flex gap-4"><span className="text-ok">Succeeded</span><span className="text-bad">Failed</span></span><span>Now</span></p>
        </div>
        <dl className="grid grid-cols-2 gap-px bg-line lg:grid-cols-1">
          {([["Tries that succeeded", rate === null ? "None yet" : `${rate}%`], ["Average answer time", total ? `${ms.toLocaleString("en")} ms` : "None yet"]] as const).map(([name, value]) => (
            <div key={name} className="flex flex-col-reverse justify-center bg-ground px-4 py-3"><dt className="text-xs text-soft">{name}</dt><dd className={total ? "digits text-3xl" : "text-soft"}>{value}</dd></div>
          ))}
        </dl>
      </div>
    </section>
  );
}
