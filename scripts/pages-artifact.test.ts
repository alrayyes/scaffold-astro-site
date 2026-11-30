import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");

const attempt = "github-pages-${{ github.run_attempt }}";

// A rerun keeps the earlier attempt's artifact, and deploy-pages fails when two
// share a name.
test("the Pages artifact is named per run attempt", () => {
  expect(workflow).toContain(`echo "name=${attempt}" >> "$GITHUB_OUTPUT"`);
  expect(workflow).toMatch(
    /upload-pages-artifact@[\s\S]*?\n +name: \${{ steps\.pages-artifact\.outputs\.name }}\n/,
  );
});

// Rerunning only the deploy has to ask for the name the upload used, not one
// made from its own attempt number.
test("the deploy asks for the name the upload job passed on", () => {
  expect(workflow).toContain("pages-artifact: ${{ steps.pages-artifact.outputs.name }}");
  expect(workflow).toContain("artifact_name: ${{ needs.reports.outputs.pages-artifact }}");
});
