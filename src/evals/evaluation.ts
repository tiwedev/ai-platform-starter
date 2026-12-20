import { z } from "zod";

const group = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
const paths = z
  .array(z.string().min(1))
  .refine(
    (items) => new Set(items).size === items.length,
    "Document paths must be unique",
  );

export const datasetSchema = z
  .array(
    z
      .object({
        question: z.string().min(1).max(10000),
        userGroups: z.array(group).max(100),
        expectedDocs: paths,
        forbiddenDocs: paths,
      })
      .strict(),
  )
  .min(1);

export const configSchema = z
  .object({
    topK: z.number().int().min(1).max(20),
    minRecall: z.number().finite().min(0).max(1),
    minMrr: z.number().finite().min(0).max(1),
  })
  .strict();

export type EvalCase = z.infer<typeof datasetSchema>[number];
export type EvalConfig = z.infer<typeof configSchema>;
export type Corpus = Map<string, string[]>;

export interface CaseResult {
  test: EvalCase;
  retrieved: string[];
  violations: string[];
  recall: number | null;
  reciprocalRank: number | null;
}

export function validateDataset(dataset: EvalCase[], corpus: Corpus): void {
  if (!dataset.some((test) => test.expectedDocs.length > 0)) {
    throw new Error("Dataset must contain at least one retrieval case");
  }
  for (const test of dataset) {
    for (const [paths, shouldBeAllowed] of [
      [test.expectedDocs, true],
      [test.forbiddenDocs, false],
    ] as const) {
      for (const path of paths) {
        const groups = corpus.get(path);
        if (!groups) throw new Error(`Unknown evaluation document: ${path}`);
        const allowed = groups.some((group) => test.userGroups.includes(group));
        if (allowed !== shouldBeAllowed) {
          throw new Error(`Invalid expected permissions for ${path}`);
        }
      }
    }
  }
}

export function evaluateCase(
  test: EvalCase,
  retrieved: string[],
  corpus: Corpus,
): CaseResult {
  const violations = retrieved.filter((path) => {
    const groups = corpus.get(path);
    if (!groups) throw new Error(`Search returned unknown document: ${path}`);
    return (
      test.forbiddenDocs.includes(path) ||
      !groups.some((group) => test.userGroups.includes(group))
    );
  });
  if (!test.expectedDocs.length) {
    return { test, retrieved, violations, recall: null, reciprocalRank: null };
  }
  const matched = new Set(
    retrieved.filter((path) => test.expectedDocs.includes(path)),
  );
  const firstRank = retrieved.findIndex((path) =>
    test.expectedDocs.includes(path),
  );
  return {
    test,
    retrieved,
    violations,
    recall: matched.size / test.expectedDocs.length,
    reciprocalRank: firstRank < 0 ? 0 : 1 / (firstRank + 1),
  };
}

export function summarize(results: CaseResult[], config: EvalConfig) {
  const scored = results.filter((result) => result.recall !== null);
  if (!scored.length) throw new Error("No retrieval cases were scored");
  const recall =
    scored.reduce((sum, result) => sum + (result.recall ?? 0), 0) /
    scored.length;
  const mrr =
    scored.reduce((sum, result) => sum + (result.reciprocalRank ?? 0), 0) /
    scored.length;
  const violations = results.reduce(
    (sum, result) => sum + result.violations.length,
    0,
  );
  return {
    recall,
    mrr,
    violations,
    passed:
      recall >= config.minRecall && mrr >= config.minMrr && violations === 0,
  };
}

function cell(value: string): string {
  return value.replaceAll("|", "\\|").replaceAll("\n", " ");
}

export function renderReport(
  results: CaseResult[],
  config: EvalConfig,
): string {
  const summary = summarize(results, config);
  const score = (value: number | null) =>
    value === null ? "N/A" : value.toFixed(3);
  const lines = [
    "# Knowledge retrieval evaluation",
    "",
    `Status: **${summary.passed ? "PASS" : "FAIL"}**`,
    "",
    `- Recall@${config.topK}: ${score(summary.recall)} (minimum ${score(config.minRecall)})`,
    `- MRR@${config.topK}: ${score(summary.mrr)} (minimum ${score(config.minMrr)})`,
    `- Permission violations: ${summary.violations} (must be 0)`,
    `- Cases: ${results.length}; retrieval-scored: ${results.filter((result) => result.recall !== null).length}`,
    "",
    "Rank refers to returned chunks; recall counts distinct expected documents. Cases without expected documents are permission-only.",
    "",
    "| Question | Groups | Expected documents | Retrieved documents in chunk order | Recall | Reciprocal rank | Violations |",
    "| --- | --- | --- | --- | ---: | ---: | --- |",
    ...results.map((result) =>
      [
        result.test.question,
        result.test.userGroups.join(", ") || "(none)",
        result.test.expectedDocs.join(", ") || "(none)",
        result.retrieved.join(", ") || "(none)",
        score(result.recall),
        score(result.reciprocalRank),
        result.violations.join(", ") || "0",
      ]
        .map(cell)
        .join(" | ")
        .replace(/^/, "| ")
        .concat(" |"),
    ),
    "",
  ];
  return lines.join("\n");
}
