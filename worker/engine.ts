import { DiagnosisError } from "../src/core/claude.ts";
import type { Evidence } from "../src/core/evidence.ts";
import { diagnoseWithRules } from "../src/core/rules.ts";
import type { Diagnosis } from "../src/core/types.ts";

export interface EngineRun {
  diagnosis: Diagnosis;
  /** Why the rules answered instead of the model. */
  notice: string | null;
}
export const NO_MODEL = "No AI model is switched on here, so the rule engine answered.";
export const DAILY_USED = "Today's AI allowance is used up, so the rule engine answered.";

/** Asks the model, or falls back to the rules with the reason written down. `ask` returns that reason when no call is allowed. */
export async function runEngine(
  evidence: Evidence, ask: () => Promise<string | ((evidence: Evidence) => Promise<Diagnosis>)>,
): Promise<EngineRun> {
  const fallback = (notice: string) => ({ diagnosis: diagnoseWithRules(evidence), notice });
  const model = await ask();
  if (typeof model === "string") return fallback(model);
  try {
    return { diagnosis: await model(evidence), notice: null };
  } catch (error) {
    console.error("diagnosis failed", error instanceof Error ? error.message : error);
    return fallback(
      error instanceof DiagnosisError
        ? "The model's answer failed validation, so the rule engine answered."
        : "The model could not be reached, so the rule engine answered.",
    );
  }
}
