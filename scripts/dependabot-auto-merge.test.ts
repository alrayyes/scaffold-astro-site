import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const workflow = readFileSync(
  new URL("../.github/workflows/dependabot-auto-merge.yml", import.meta.url),
  "utf8",
);
const code = workflow.replace(/^\s*#.*$/gm, "");

// A merge made with GITHUB_TOKEN starts no workflows, so release.yml never ran.
// pull_request_target reads the one copy of the token, in the Actions store.
test("Dependabot merges are armed with a token that triggers workflows", () => {
  expect(code).toMatch(/^on: pull_request_target$/m);
  expect(code).toContain("GH_TOKEN: ${{ secrets.RELEASE_TOKEN }}");
  expect(code).toMatch(/^permissions: \{\}$/m);
});

// The actor is whoever caused the event, so a fork's pull request can borrow it.
test("only a Dependabot pull request from this repository reaches the token", () => {
  expect(code).toContain(
    "if: github.event.pull_request.user.login == 'dependabot[bot]' && github.event.pull_request.head.repo.full_name == github.repository\n",
  );
  expect(code).not.toContain("github.actor");
  expect(code).not.toContain("actions/checkout");
});
