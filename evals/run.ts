import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { parseArgs, promisify } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { buildCases, type Case, type Split } from "../src/core/cases.ts";
import { DEFAULT_MODEL, diagnoseWithClaude, DiagnosisError, PROMPT_VERSION } from "../src/core/claude.ts";
import { diagnoseWithRules } from "../src/core/rules.ts";
import { score, type CaseResult, type Report } from "../src/core/score.ts";
import { diagnoseWithOpenModel, UnusableAnswer, type RunModel } from "../src/core/workers-ai.ts";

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
    model: { type: "string" },
    /** Cases per cause, for a cheaper partial run. */
    limit: { type: "string" },
    /** Only these causes, separated by commas. */
    causes: { type: "string" },
    /** Workers AI: stop before spending more of the free daily allowance than this. */
    neurons: { type: "string", default: "3500" },
  },
});
const engine = values.engine === "claude" || values.engine === "workers-ai" ? values.engine : "rules";
const model = values.model ?? (engine === "claude" ? DEFAULT_MODEL : "@cf/openai/gpt-oss-120b");
const split: Split = values.split === "test" ? "test" : "dev";
const seen = new Map<string, number>();
const cases = (await buildCases(split)).filter((c) => {
  seen.set(c.expected, (seen.get(c.expected) ?? 0) + 1);
  if (values.causes && !values.causes.split(",").includes(c.expected)) return false;
  return !values.limit || seen.get(c.expected)! <= Number(values.limit);
});

const client = engine === "claude" ? new Anthropic() : null;
const durations: number[] = [];
let costUsd = 0;
let neurons = 0;

const exec = promisify(execFile);
/** Uses the signed-in `cf` CLI, so no API token has to be created or stored. */
const runWithCli: RunModel = async (name, input) => {
  if (neurons >= Number(values.neurons)) throw new Error(`Stopped after ${Math.round(neurons)} neurons. Raise --neurons to go on.`);
  const { stdout } = await exec("node_modules/.bin/cf", ["ai", "run", name, "--quiet", "--body", JSON.stringify(input)], { maxBuffer: 1e7 })
    .catch((error) => { throw new Error(`Workers AI: ${/"message":"([^"]+)"/.exec(error.stderr)?.[1] ?? "the command failed"}`); });
  return JSON.parse(stdout);
};

async function evaluate(c: Case): Promise<CaseResult> {
  const base = { id: c.id, expected: c.expected, note: c.note };
  if (engine === "rules") {
    const d = diagnoseWithRules(c.evidence);
    return { ...base, actual: d.cause, summary: d.summary };
  }
  const started = performance.now();
  try {
    if (!client) {
      const run = await diagnoseWithOpenModel(runWithCli, c.evidence, model);
      durations.push(performance.now() - started);
      neurons += run.neurons;
      return { ...base, actual: run.diagnosis.cause, summary: run.diagnosis.summary };
    }
    const run = await diagnoseWithClaude(client, c.evidence, model);
    durations.push(performance.now() - started);
    const [input, output] = PRICES[model] ?? [NaN, NaN];
    costUsd += (run.inputTokens * input + run.outputTokens * output) / 1e6;
    return { ...base, actual: run.diagnosis.cause, summary: run.diagnosis.summary };
  } catch (error) {
    // Only an unusable answer counts against the model. Auth, network and rate errors stop the run.
    if (!(error instanceof DiagnosisError)) throw error;
    if (error instanceof UnusableAnswer) neurons += error.neurons;
    return { ...base, actual: null, summary: error.message };
  }
}

const PARALLEL = engine === "workers-ai" ? 5 : 8;
const results: CaseResult[] = [];
for (let i = 0; i < cases.length; i += PARALLEL) results.push(...(await Promise.all(cases.slice(i, i + PARALLEL).map(evaluate))));

const report: Report = {
  engine,
  split,
  model: engine === "rules" ? "rules-v1" : model,
  promptVersion: engine === "rules" ? null : PROMPT_VERSION,
  date: new Date().toISOString().slice(0, 10),
  score: score(results),
  medianMs: durations.length ? Math.round(durations.sort((a, b) => a - b)[Math.floor(durations.length / 2)]!) : null,
  costPerDiagnosisUsd: client && Number.isFinite(costUsd) ? costUsd / results.length : null,
  ...(engine === "workers-ai" && { neuronsPerDiagnosis: Math.round(neurons / results.length) }),
  results,
};
console.log(`${engine} ${report.model} on ${split}:`, report.score, `median ${report.medianMs} ms, ${Math.round(neurons)} neurons`);
for (const r of results) if (r.actual !== r.expected) console.log(`  ${r.id}: expected ${r.expected}, got ${r.actual}. ${r.summary}`);

if (values.limit || values.causes) console.log("Partial run: nothing written.");
else {
  const file = `evals/results/${engine}-${split}.json`;
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Wrote ${file}`);
}
