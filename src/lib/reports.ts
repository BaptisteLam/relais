import type { Report } from "@/core/score.ts";

const files = import.meta.glob<Report>("../../evals/results/*-test.json", { eager: true, import: "default" });
const reports = Object.values(files);

/** Held-out results only. Tuning scores are never shown as results. */
export const rules = reports.find((r) => r.engine === "rules")!;
/** Measured models, best first. */
export const models = reports.filter((r) => r.engine !== "rules").sort((a, b) => b.score.correct - a.score.correct);
export const model = models[0] ?? null;
