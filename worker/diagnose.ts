import { exports } from "cloudflare:workers";
import { PLANS } from "../src/core/plans.ts";
import type { ProjectDiagnosis } from "../src/lib/platform-types.ts";
import * as db from "./db.ts";
import { DAILY_USED, NO_MODEL, runEngine, type EngineRun } from "./engine.ts";
import { modelFor } from "./model.ts";

/** Diagnoses a real project. Only an answer from the model counts against its owner's month. */
export async function diagnoseProject(
  env: Env, project: Pick<db.ProjectAccess, "id" | "ownerId" | "ownerPlan">,
): Promise<{ diagnosis: ProjectDiagnosis } | { error: string }> {
  const target = exports.Project.getByName(project.id);
  const started = await target.startDiagnosis();
  if ("error" in started) return started;
  const now = Date.now();
  let counted = false;
  let run: EngineRun | null = null;
  try {
    run = await runEngine(started.evidence, async () => {
      const model = modelFor(env);
      if (!model) return NO_MODEL;
      counted = await db.takeDiagnosis(env.DB, project.ownerId, project.ownerPlan, now);
      if (!counted) return `This month's ${PLANS[project.ownerPlan].diagnoses} AI diagnoses are used up, so the rule engine answered.`;
      return (await model.reserve("projects")) ?? DAILY_USED;
    });
  } finally {
    if (counted && run?.notice !== null) await db.refundDiagnosis(env.DB, project.ownerId, now);
    if (!run) await target.cancelDiagnosis();
  }
  return { diagnosis: await target.finishDiagnosis(run, started.evidence) };
}
