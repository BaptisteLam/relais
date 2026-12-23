import { useState } from "react";
import { CAUSE_INFO } from "@/core/faults.ts";
import type { Report } from "@/core/score.ts";
import { modelName } from "@/core/types.ts";
import { model, models, rules } from "@/lib/reports.ts";

export function Reliability() {
  const shown = model ?? rules;
  return (
    <div className="shell py-16 sm:py-24">
      <h1 className="max-w-4xl text-[clamp(2.5rem,6vw,4.5rem)]">
        How often the diagnosis is right. <span className="text-faint">And every time it isn't.</span>
      </h1>
      <p className="mt-6 max-w-2xl text-lg text-soft">
        The relay breaks things on purpose, so the true cause is always known. Each engine reads the same {rules.score.total} delivery logs,
        kept apart from the 80 used for tuning, and never sees the answer.
      </p>

      <section className="mt-16 border-t border-line" aria-label="Scores">
        {models.length === 0 && <Row name="AI model" detail="Reads the whole log, including the error text" report={null} />}
        {models.map((r) => <Row key={r.model} name={modelName(r.model)} detail="AI model. Reads the whole log, including the error text" report={r} />)}
        <Row name="Simple rules" detail="Status codes, sizes and clocks. No AI" report={rules} />
      </section>
      {!model && (
        <p className="mt-6 max-w-2xl text-soft">
          No model has been measured yet. Until then there is no evidence here that one beats the rules.
        </p>
      )}

      <Cases report={shown} />

      <section className="mt-24 max-w-2xl">
        <h2 className="text-3xl">What this score doesn't prove</h2>
        <ul className="mt-6 grid gap-4 text-soft">
          <li><strong className="font-medium text-ink">The failures are simulated.</strong> Real incidents are messier, and often have more than one cause.</li>
          <li><strong className="font-medium text-ink">Forty cases is a small sample.</strong> A gap of one or two cases between engines means little.</li>
          <li><strong className="font-medium text-ink">Some logs mislead on purpose.</strong> A few destinations use the wrong status code, and some error texts try to give the model orders.</li>
          <li><strong className="font-medium text-ink">One author.</strong> The same person wrote the failures, the rules and the model's instructions, which can favour both engines.</li>
          <li><strong className="font-medium text-ink">Four cases have no answer.</strong> There, the only correct reply is “undetermined”.</li>
        </ul>
      </section>
    </div>
  );
}

function Row({ name, detail, report }: { name: string; detail: string; report: Report | null }) {
  const s = report?.score;
  return (
    <div className="grid items-center gap-x-8 gap-y-4 border-b border-line py-7 md:grid-cols-[15rem_1fr_7rem]">
      <div><h2 className="text-xl font-medium tracking-tight">{name}</h2><p className="mt-1 text-sm text-soft">{detail}</p></div>
      <div className="max-md:order-3">
        <div className="flex h-3 gap-[2px]" aria-hidden>
          {Array.from({ length: rules.score.total }, (_, i) => (
            <span key={i} className={`flex-1 ${s && i < s.correct ? "bg-ok" : s && i < s.correct + s.falseClaims ? "bg-bad" : s ? "bg-wait" : "bg-raised"}`} />
          ))}
        </div>
        <p className="mt-3 text-sm text-soft">
          {s ? (
            <>
              {s.falseClaims} wrong cause{s.falseClaims === 1 ? "" : "s"} stated as fact, {s.missed + s.noAnswer} without an answer.{" "}
              Said “undetermined” in {s.abstentionsCorrect} of the {s.abstentionsExpected} cases that call for it.
              {report.medianMs !== null && ` ${(report.medianMs / 1000).toFixed(1)} s per diagnosis${report.costPerDiagnosisUsd === null ? "" : `, $${report.costPerDiagnosisUsd.toFixed(4)}`}.`}
              {" "}Measured {report.date}.
            </>
          ) : "Not measured yet."}
        </p>
      </div>
      <p className="text-4xl tracking-tighter tabular-nums md:text-right">
        {s ? <>{s.correct}<span className="text-faint">/{s.total}</span></> : <span className="text-faint" aria-label="No score">–</span>}
      </p>
    </div>
  );
}

function Cases({ report }: { report: Report }) {
  const [all, setAll] = useState(false);
  const wrong = report.results.filter((r) => r.actual !== r.expected);
  const rows = all ? report.results : wrong;
  return (
    <section className="mt-24">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-3xl">{report.engine === "rules" ? "The rules' cases" : "The model's cases"}</h2>
        <div className="flex gap-5 text-sm" role="group" aria-label="Filter cases">
          {([[false, `Mistakes (${wrong.length})`], [true, `All (${report.results.length})`]] as const).map(([value, text]) => (
            <button key={text} aria-pressed={all === value} onClick={() => setAll(value)}
              className="border-b border-transparent py-2 text-soft hover:text-ink aria-pressed:border-ink aria-pressed:text-ink">{text}</button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? <p className="mt-6 text-soft">No mistakes on these cases.</p> : (
        <ul className="mt-6 border-t border-line">
          {rows.map((r) => (
            <li key={r.id} className="grid gap-x-8 gap-y-1 border-b border-line py-4 md:grid-cols-[1fr_1fr_1.6fr]">
              <p><span className="text-sm text-faint">True cause </span><br className="max-md:hidden" />{CAUSE_INFO[r.expected].label}</p>
              <p><span className="text-sm text-faint">Answer </span><br className="max-md:hidden" />
                <span className={r.actual === r.expected ? "text-ok" : "text-bad"}>{r.actual ? CAUSE_INFO[r.actual].label : "No usable answer"}</span></p>
              <p className="text-sm text-soft">{r.summary}{r.expected === "undetermined" && ` ${r.note}`}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
