import { spawn } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";

describe("evaluation CLI", () => {
  let directory: string;

  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "knowledge-eval-"));
    await mkdir(path.join(directory, "evals"));
    await copyFile(
      "evals/dataset.json",
      path.join(directory, "evals/dataset.json"),
    );
    await symlink(
      path.resolve("docs-sample"),
      path.join(directory, "docs-sample"),
    );
    await symlink(path.resolve("dist"), path.join(directory, "dist"));
    await writeFile(
      path.join(directory, "evals/config.json"),
      JSON.stringify({ topK: 1, minRecall: 1, minMrr: 0 }),
    );
  });

  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it("writes a failing report and exits nonzero when recall misses the threshold", async () => {
    const child = spawn(process.execPath, ["dist/evals/run.js"], {
      cwd: directory,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    const report = await readFile(
      path.join(directory, "evals/report.md"),
      "utf8",
    );
    expect(output).toContain("Status: **FAIL**");
    expect(code).toBe(1);
    expect(report).toContain("Recall@1:");
    expect(report).toContain("Status: **FAIL**");
    expect(report).toContain("Permission violations: 0");
  });
});
