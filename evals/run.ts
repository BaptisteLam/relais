import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { buildCases, type Case, type Split } from "../src/core/cases.ts";
import { DEFAULT_MODEL, diagnoseWithClaude, DiagnosisError, PROMPT_VERSION } from "../src/core/claude.ts";
import { diagnoseWithRules } from "../src/core/rules.ts";
import { score, type CaseResult, type Report } from "../src/core/score.ts";

// USD per million tokens, from the public price list on 2026-12-10. Unknown models report no cost.
const PRICES: Record<string, [input: number, output: number]> = {
  "claude-opus-5-6": [4, 20],
  "claude-sonnet-5-6": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

const { values } = parseArgs({
  options: {
    engine: { type: "string", default: "rules" },
    split: { type: "string", default: "dev" },
    model: { type: "string", default: DEFAULT_MODEL },
    limit: { type: "string" },
  },
});
const engine = values.engine === "claude" ? "claude" : "rules";
const split: Split = values.split === "test" ? "test" : "dev";
const cases = (await buildCases(split)).slice(0, values.limit ? Number(values.limit) : undefined);

const client = engine === "claude" ? new Anthropic() : null;
const durations: number[] = [];
let costUsd = 0;

async function evaluate(c: Case): Promise<CaseResult> {
  const base = { id: c.id, expected: c.expected, note: c.note };
  if (!client) {
    const d = diagnoseWithRules(c.evidence);
    return { ...base, actual: d.cause, summary: d.summary };
  }
  const started = performance.now();
  try {
    const run = await diagnoseWithClaude(client, c.evidence, values.model);
    durations.push(performance.now() - started);
    const [input, output] = PRICES[values.model!] ?? [NaN, NaN];
    costUsd += (run.inputTokens * input + run.outputTokens * output) / 1e6;
    return { ...base, actual: run.diagnosis.cause, summary: run.diagnosis.summary };
  } catch (error) {
    // Only an unusable answer counts against the model. Auth, network and rate errors stop the run.
    if (!(error instanceof DiagnosisError)) throw error;
    return { ...base, actual: null, summary: error.message };
  }
}

const results: CaseResult[] = [];
for (let i = 0; i < cases.length; i += 8) results.push(...(await Promise.all(cases.slice(i, i + 8).map(evaluate))));

const report: Report = {
  engine,
  split,
  model: client ? values.model! : "rules-v1",
  promptVersion: client ? PROMPT_VERSION : null,
  date: new Date().toISOString().slice(0, 10),
  score: score(results),
  medianMs: durations.length ? Math.round(durations.sort((a, b) => a - b)[Math.floor(durations.length / 2)]!) : null,
  costPerDiagnosisUsd: client && Number.isFinite(costUsd) ? costUsd / results.length : null,
  results,
};
console.log(`${engine} on ${split}:`, report.score);
for (const r of results) if (r.actual !== r.expected) console.log(`  ${r.id}: expected ${r.expected}, got ${r.actual}`);

if (values.limit) console.log("Partial run: nothing written.");
else {
  const file = `evals/results/${engine}-${split}.json`;
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Wrote ${file}`);
}
