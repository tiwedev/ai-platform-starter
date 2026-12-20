import { describe, expect, it } from "@jest/globals";
import {
  datasetSchema,
  evaluateCase,
  renderReport,
  summarize,
  validateDataset,
} from "./evaluation.js";
import type { EvalCase } from "./evaluation.js";

const corpus = new Map([
  ["one.md", ["engineering"]],
  ["two.md", ["engineering"]],
  ["hr.md", ["hr"]],
]);
const test: EvalCase = {
  question: "Find the documents",
  userGroups: ["engineering"],
  expectedDocs: ["one.md", "two.md"],
  forbiddenDocs: ["hr.md"],
};
const config = { topK: 5, minRecall: 0.5, minMrr: 0.5 };

describe("retrieval evaluation", () => {
  it("counts unique expected documents and uses the first matching chunk rank", () => {
    const result = evaluateCase(test, ["one.md", "one.md", "hr.md"], corpus);
    expect(result.recall).toBe(0.5);
    expect(result.reciprocalRank).toBe(1);
    expect(result.violations).toEqual(["hr.md"]);
    expect(summarize([result], config).passed).toBe(false);
  });

  it("fails for a forbidden document even when it is not explicitly listed", () => {
    const result = evaluateCase(
      { ...test, forbiddenDocs: [] },
      ["hr.md"],
      corpus,
    );
    expect(result.violations).toEqual(["hr.md"]);
  });

  it("excludes permission-only cases from averages but still detects leaks", () => {
    const retrieval = evaluateCase(test, ["two.md", "one.md"], corpus);
    const permissionOnly = evaluateCase(
      { ...test, expectedDocs: [], userGroups: [] },
      ["hr.md"],
      corpus,
    );
    const summary = summarize([retrieval, permissionOnly], config);
    expect(summary).toMatchObject({
      recall: 1,
      mrr: 1,
      violations: 1,
      passed: false,
    });
    expect(renderReport([retrieval, permissionOnly], config)).toContain(
      "Permission violations: 1",
    );
  });

  it("fails below either configured metric threshold", () => {
    const result = evaluateCase(test, ["one.md"], corpus);
    expect(summarize([result], config).passed).toBe(true);
    expect(summarize([result], { ...config, minRecall: 0.6 }).passed).toBe(
      false,
    );
    const second = evaluateCase(
      { ...test, expectedDocs: ["one.md"] },
      ["two.md", "one.md"],
      corpus,
    );
    expect(summarize([second], config).passed).toBe(true);
    expect(summarize([second], { ...config, minMrr: 0.6 }).passed).toBe(false);
  });

  it("rejects inconsistent labels and unknown results", () => {
    expect(() =>
      validateDataset([{ ...test, expectedDocs: ["hr.md"] }], corpus),
    ).toThrow("Invalid expected permissions");
    expect(() =>
      validateDataset([{ ...test, forbiddenDocs: ["missing.md"] }], corpus),
    ).toThrow("Unknown evaluation document");
    expect(() => evaluateCase(test, ["missing.md"], corpus)).toThrow(
      "unknown document",
    );
    expect(() =>
      datasetSchema.parse([{ ...test, expectedDocs: ["", ""] }]),
    ).toThrow();
  });
});
