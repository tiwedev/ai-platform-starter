import { describe, expect, it } from "@jest/globals";
import { parseDocument } from "./chunking.js";

describe("Markdown parsing and chunking", () => {
  it("uses headings and splits long sections with overlap", () => {
    const doc = parseDocument(
      "---\ntitle: Guide\nallowed_groups: [engineering, public]\n---\n# First\nabcdefghijk\n## Second\nshort",
      "guide.md",
      12,
      3,
    );
    expect(doc.title).toBe("Guide");
    expect(doc.groups).toEqual(["engineering", "public"]);
    expect(doc.chunks).toEqual([
      "# First\nabcd",
      "bcdefghijk",
      "## Second\nsh",
      "short",
    ]);
  });

  it("does not split headings inside code fences", () => {
    const doc = parseDocument(
      "---\nallowed_groups: [public]\n---\n# Example\n```\n# not a heading\n```",
      "guide.md",
      200,
      0,
    );
    expect(doc.chunks).toHaveLength(1);
  });

  it.each([
    "",
    "allowed_groups: []",
    "allowed_groups: hr",
    "allowed_groups: [HR]",
  ])("rejects missing or invalid access rules: %s", (metadata) => {
    expect(() =>
      parseDocument(`---\n${metadata}\n---\n# Hello`, "guide.md", 100, 10),
    ).toThrow("allowed_groups");
  });
});
