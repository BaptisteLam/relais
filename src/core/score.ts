import type { Cause } from "./types.ts";

export interface CaseResult {
  id: string;
  expected: Cause;
  /** Null when the engine gave no usable answer. Counts as wrong. */
  actual: Cause | null;
  summary: string;
  note: string;
}

export interface Score {
  total: number;
  correct: number;
  /** Named a specific cause and was wrong: the costly kind of mistake. */
  falseClaims: number;
  /** Answered "undetermined" although the log was conclusive. */
  missed: number;
  noAnswer: number;
  abstentionsExpected: number;
  abstentionsCorrect: number;
}

export function score(results: CaseResult[]): Score {
  const count = (test: (r: CaseResult) => boolean) => results.filter(test).length;
  return {
    total: results.length,
    correct: count((r) => r.actual === r.expected),
    falseClaims: count((r) => r.actual !== null && r.actual !== "undetermined" && r.actual !== r.expected),
    missed: count((r) => r.actual === "undetermined" && r.expected !== "undetermined"),
    noAnswer: count((r) => r.actual === null),
    abstentionsExpected: count((r) => r.expected === "undetermined"),
    abstentionsCorrect: count((r) => r.expected === "undetermined" && r.actual === "undetermined"),
  };
}

export interface Report {
  engine: "claude" | "workers-ai" | "rules";
  split: "dev" | "test";
  model: string;
  promptVersion: string | null;
  date: string;
  score: Score;
  medianMs: number | null;
  costPerDiagnosisUsd: number | null;
  /** Workers AI only: units of the free daily allowance. */
  neuronsPerDiagnosis?: number;
  results: CaseResult[];
}
