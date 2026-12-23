import type Anthropic from "@anthropic-ai/sdk";
import { diagnoseWithClaude, DiagnosisError } from "../src/core/claude.ts";
import type { Evidence } from "../src/core/evidence.ts";
import { diagnoseWithRules } from "../src/core/rules.ts";
import type { Diagnosis } from "../src/core/types.ts";

export interface EngineRun {
  diagnosis: Diagnosis;
  /** Why the rules answered instead of the model. */
  notice: string | null;
}

/** Asks the model when `allow` says so, and falls back to the rules with the reason written down. */
export async function runEngine(
  evidence: Evidence, client: Anthropic | null, model: string, allow: () => Promise<string | null>,
): Promise<EngineRun> {
  const fallback = (notice: string) => ({ diagnosis: diagnoseWithRules(evidence), notice });
  if (!client) return fallback("No model key is configured here, so the rule engine answered.");
  const refusal = await allow();
  if (refusal) return fallback(refusal);
  try {
    return { diagnosis: (await diagnoseWithClaude(client, evidence, model)).diagnosis, notice: null };
  } catch (error) {
    console.error("diagnosis failed", error instanceof Error ? error.message : error);
    return fallback(
      error instanceof DiagnosisError
        ? "The model's answer failed validation, so the rule engine answered."
        : "The model could not be reached, so the rule engine answered.",
    );
  }
}
