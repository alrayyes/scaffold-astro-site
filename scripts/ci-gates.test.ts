import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Step = { if?: string; run?: string; env?: Record<string, string> };
type Job = { needs?: string | string[]; if?: string; steps: Step[] };

const { jobs } = Bun.YAML.parse(
  readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8"),
) as { jobs: Record<string, Job> };

const gated = Object.entries(jobs).filter(([, job]) => [job.needs].flat().includes("changes"));

// GitHub counts a skipped required check as a success, so a job that waits for
// changes has to run, and fail, when changes didn't succeed.
test.each(gated)("a failed changes job fails %s", (_, job) => {
  expect(job.if).toStartWith("always() && (needs.changes.result != 'success' || ");
  const [guard] = job.steps;
  expect(guard?.if).toBe("needs.changes.result != 'success'");
  expect(Bun.spawnSync(["sh", "-ec", guard?.run ?? ""]).exitCode).not.toBe(0);
});

test("audit is one of the jobs that waits for changes", () => {
  expect(gated.map(([name]) => name)).toContain("audit");
});

// Runs the step that diffs the pull request, as GitHub would, against a stub git.
function runDiffStep(git: string, cwd = new URL("..", import.meta.url).pathname) {
  const step: { run?: string; shell?: string } | undefined = (
    jobs.changes?.steps as { run?: string; shell?: string }[] | undefined
  )?.find((s) => s.run?.includes("git diff"));
  const dir = mkdtempSync(join(tmpdir(), "diff-step-"));
  writeFileSync(join(dir, "git"), `#!/bin/sh\n${git}\n`, { mode: 0o755 });
  const output = join(dir, "output");
  writeFileSync(output, "");
  // GitHub's default shell is `bash -e`; `shell: bash` adds `-o pipefail`.
  const flags = step?.shell === "bash" ? ["-eo", "pipefail"] : ["-e"];
  const script = (step?.run ?? "exit 127")
    .replace(/\$\{\{ github\.event_name \}\}/g, "pull_request")
    .replace(/\$\{\{[^}]*\}\}/g, "base");
  const { exitCode } = Bun.spawnSync(["bash", ...flags, "-c", script], {
    cwd,
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      EVENT: "pull_request",
      BASE: "base",
      GITHUB_OUTPUT: output,
    },
  });
  return { exitCode, output: readFileSync(output, "utf8") };
}

// In a pipe, or in an `if`, a failed diff reads as "nothing changed" and the
// checks it gates are skipped, which GitHub counts as a pass.
test("a failed git diff fails the step", () => {
  expect(runDiffStep('[ "$1" != diff ]').exitCode).not.toBe(0);
});

test("the step still reads the diff", () => {
  const changed = runDiffStep('[ "$1" != diff ] || echo package.json');
  expect(changed.exitCode).toBe(0);
  expect(changed.output).toContain("deps=true");
  const unrelated = runDiffStep('[ "$1" != diff ] || echo README.md');
  expect(unrelated.exitCode).toBe(0);
  expect(unrelated.output).not.toContain("deps=true");
});
