import { z } from "zod";
import { checkCitations, DiagnosisError, Output, renderEvidence, SYSTEM } from "./claude.ts";
import type { Evidence } from "./evidence.ts";
import type { Diagnosis } from "./types.ts";

/** Sends one request to Workers AI: the binding in the Worker, the `cf` CLI in the evaluation. */
export type RunModel = (model: string, input: Record<string, unknown>) => Promise<unknown>;

export interface OpenModelRun {
  diagnosis: Diagnosis;
  /** Cloudflare's unit of use. An account gets 10,000 a day for free. */
  neurons: number;
}

const Answer = z.object({
  choices: z.array(z.object({ finish_reason: z.string().nullable(), message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z.object({ neurons: z.number() }),
});

/** An answer that was paid for but can't be used. Its cost still counts. */
export class UnusableAnswer extends DiagnosisError {
  readonly neurons: number;
  constructor(message: string, neurons: number) {
    super(message);
    this.neurons = neurons;
  }
}

/** The answer's format only allows attempts that exist in this log. */
function answerFormat(evidence: Evidence) {
  const refs = evidence.attempts.map((a) => a.ref);
  const cited = Output.shape.evidence.element.extend({ attempt: z.enum(refs).describe("The ref of one attempt.") });
  return z.toJSONSchema(Output.extend({ evidence: z.array(cited).min(1).max(4) }));
}

export async function diagnoseWithOpenModel(run: RunModel, evidence: Evidence, model: string): Promise<OpenModelRun> {
  const raw = await run(model, {
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: renderEvidence(evidence) }],
    max_completion_tokens: 4000,
    temperature: 0,
    response_format: { type: "json_schema", json_schema: { name: "diagnosis", strict: true, schema: answerFormat(evidence) } },
  });
  const { choices: [choice], usage: { neurons } } = Answer.parse(raw);
  if (choice!.finish_reason !== "stop") throw new UnusableAnswer(`No usable answer (${choice!.finish_reason}).`, neurons);
  try {
    // The format is requested, not guaranteed: open models can still break it.
    const output = Output.parse(JSON.parse(choice!.message.content ?? ""));
    checkCitations(output.evidence.map((e) => e.attempt), evidence);
    return { diagnosis: { cause: output.cause, summary: output.summary, evidence: output.evidence, engine: "workers-ai", model }, neurons };
  } catch (error) {
    throw new UnusableAnswer(error instanceof DiagnosisError ? error.message : "The answer didn't follow the format.", neurons);
  }
}
