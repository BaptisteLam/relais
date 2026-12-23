import { exports } from "cloudflare:workers";
import Anthropic from "@anthropic-ai/sdk";
import { diagnoseWithClaude } from "../src/core/claude.ts";
import type { Evidence } from "../src/core/evidence.ts";
import type { Diagnosis } from "../src/core/types.ts";
import { diagnoseWithOpenModel, UnusableAnswer } from "../src/core/workers-ai.ts";

export interface Model {
  /** Sets aside today's share for one diagnosis. Null when it is used up; otherwise asks the model. */
  reserve(use: "demo" | "projects"): Promise<((evidence: Evidence) => Promise<Diagnosis>) | null>;
}

const TIMEOUT_MS = 45_000;
/** More than the longest answer allowed can cost, so calls running together can't pass the limit. */
const RESERVED_NEURONS = 350;

/** `DIAGNOSIS_MODEL` decides: a Workers AI model, a Claude model (needs a key), or nothing. */
export function modelFor(env: Env): Model | null {
  const model = env.DIAGNOSIS_MODEL;
  if (model.startsWith("@cf/")) return openModel(env, model);
  if (model && env.ANTHROPIC_API_KEY) return claude(env, model);
  return null;
}

function openModel(env: Env, model: string): Model {
  return {
    async reserve(use) {
      const budget = exports.Budget.getByName("neurons");
      // The demo is open to anyone, so it can't use up what customers need.
      const day = await budget.take(Number(use === "demo" ? env.DEMO_DAILY_NEURONS : env.DAILY_NEURONS), RESERVED_NEURONS);
      if (!day) return null;
      return async (evidence) => {
        try {
          const run = await diagnoseWithOpenModel(
            (name, input) => env.AI.run(name as keyof AiModels, input as never, { signal: AbortSignal.timeout(TIMEOUT_MS) }), evidence, model);
          await budget.settle(day, RESERVED_NEURONS, run.neurons);
          return run.diagnosis;
        } catch (error) {
          // After any other failure the real use is unknown, so the full amount stays counted.
          if (error instanceof UnusableAnswer) await budget.settle(day, RESERVED_NEURONS, error.neurons);
          throw error;
        }
      };
    },
  };
}

function claude(env: Env, model: string): Model {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: TIMEOUT_MS, maxRetries: 1 });
  return {
    async reserve(use) {
      const limit = Number(use === "demo" ? env.DAILY_DIAGNOSES : env.PROJECT_DAILY_DIAGNOSES);
      if (!(await exports.Budget.getByName(use === "demo" ? "global" : "projects").take(limit))) return null;
      return async (evidence) => (await diagnoseWithClaude(client, evidence, model)).diagnosis;
    },
  };
}
