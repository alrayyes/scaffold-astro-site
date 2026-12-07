import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const workflow = readFileSync(
  new URL("../.github/workflows/dependabot-auto-merge.yml", import.meta.url),
  "utf8",
);

// A merge made with GITHUB_TOKEN starts no workflows, so release.yml never ran.
test("Dependabot merges are armed with a token that triggers workflows", () => {
  expect(workflow).toMatch(/^on: pull_request_target$/m);
  expect(workflow).toContain("GH_TOKEN: ${{ secrets.RELEASE_TOKEN }}");
  expect(workflow).toContain("if: github.actor == 'dependabot[bot]'");
});

// pull_request_target holds secrets, so the pull request's code must not run.
test("the pull_request_target job never checks out code", () => {
  expect(workflow).not.toContain("actions/checkout");
});
