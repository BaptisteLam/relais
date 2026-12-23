import type { Report } from "@/core/score.ts";

const files = import.meta.glob<Report>("../../evals/results/*-test.json", { eager: true, import: "default" });
const reports = Object.values(files);

/** Held-out results only. Tuning scores are never shown as results. */
export const rules = reports.find((r) => r.engine === "rules")!;
export const claude = reports.find((r) => r.engine === "claude") ?? null;
