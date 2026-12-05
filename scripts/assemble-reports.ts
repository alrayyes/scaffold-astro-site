// Gathers the reports CI produced into the directory Pages serves at
// <page_url>/reports/, in the layout every repo publishes. Run it as
// `bun scripts/assemble-reports.ts <out-dir>` from the repo root, after the
// test, coverage and Lighthouse steps have written their files.
//
// It refuses to run when a required file is missing: a half-populated reports
// directory would deploy, replace the last good one, and 404 the links that
// point at it. The one exception is `--no-lighthouse`, which a pull request
// passes because it skips the audit (nothing gates on it); the default branch
// never does.

import { createHash } from "node:crypto";
import { access, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

export interface IndexLink {
  label: string;
  href: string;
}

const REQUIRED = [
  "coverage/junit-unit.xml",
  "coverage/lcov.info",
  "coverage/coverage.xml",
  "coverage/html/index.html",
  "playwright-report/junit.xml",
];
const LIGHTHOUSE_REQUIRED = "lighthouse-report/manifest.json";

// Pages has no directory listing, so every directory a link points at needs a
// page of its own. No colours of its own: `color-scheme` lets the browser's
// defaults follow light and dark mode.
export function renderIndex(title: string, links: IndexLink[]): string {
  const items = links
    .map(
      ({ label, href }) =>
        `      <li><a href="${Bun.escapeHTML(href)}">${Bun.escapeHTML(label)}</a></li>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${Bun.escapeHTML(title)}</title>
    <style>
      :root { color-scheme: light dark; }
      body { font: 1rem/1.5 system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; }
      li { margin: 0.5rem 0; }
    </style>
  </head>
  <body>
    <main>
      <h1>${Bun.escapeHTML(title)}</h1>
      <ul>
${items}
      </ul>
    </main>
  </body>
</html>
`;
}

interface ManifestEntry {
  url: string;
  isRepresentativeRun?: boolean;
  htmlPath: string;
  jsonPath: string;
  [key: string]: unknown;
}

// Linux caps a file name at 255 bytes. The slug is ASCII by then, so its length
// is its byte length, and 160 leaves room for `-<n>.report.html` with margin.
const MAX_SLUG = 160;

// `/` becomes `index`, `/blog/post.html` becomes `blog-post`. The result is
// plain ASCII: percent-encoding would be decoded by the browser following the
// index link, and miss the file. A non-ASCII character becomes `_` and its
// code point in hex (`/café` is `caf_e9`) rather than being dropped, so pages
// that differ only there keep different names and none falls back to `index`.
// A malformed %-sequence is kept as typed instead of failing the assembly. A
// slug past the file-name limit is cut and ends in a hash of the full path, so
// two long paths with the same start stay apart.
export function pageSlug(url: string): string {
  const { pathname } = new URL(url);
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {}
  const slug = path
    .replace(/\.html?$/, "")
    .replace(/\P{ASCII}/gu, (char) => `_${char.codePointAt(0)?.toString(16)}`)
    .replace(/[^A-Za-z0-9._]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length > MAX_SLUG) {
    const hash = createHash("sha256").update(pathname).digest("hex").slice(0, 8);
    return `${slug.slice(0, MAX_SLUG - 9).replace(/-+$/, "")}-${hash}`;
  }
  return slug || "index";
}

// Lighthouse CI stamps every file name with the run's time, so each deploy
// renamed all of them and a manifest cached by the CDN pointed at files that
// were gone. Name each file for its page instead: the representative run is
// `<page>.report.*`, any other run of that page `<page>-2.report.*` and so on.
// The manifest is rewritten to the new bare file names.
export async function stabiliseLighthouse({ from, to }: { from: string; to: string }) {
  const manifest: ManifestEntry[] = JSON.parse(await readFile(join(from, "manifest.json"), "utf8"));
  // Representative run first, then the rest oldest first, so a run's number
  // doesn't depend on the order the manifest lists them in.
  const ordered = [...manifest].sort(
    (a, b) =>
      Number(!!b.isRepresentativeRun) - Number(!!a.isRepresentativeRun) ||
      basename(a.htmlPath).localeCompare(basename(b.htmlPath)),
  );
  const seen = new Map<string, number>();
  const owner = new Map<string, string>();
  const renamed = new Map<ManifestEntry, ManifestEntry>();

  await mkdir(to, { recursive: true });
  for (const entry of ordered) {
    const slug = pageSlug(entry.url);
    const first = owner.get(slug);
    if (first !== undefined && first !== entry.url) {
      throw new Error(
        `lighthouse report name clash: ${first} and ${entry.url} both map to ${slug}`,
      );
    }
    const n = (seen.get(slug) ?? 0) + 1;
    seen.set(slug, n);
    const stem = n === 1 ? slug : `${slug}-${n}`;
    // Two pages that flatten to one name, or a page named like another's
    // numbered run (`/foo-2` and the second run of `/foo`), would overwrite
    // or impersonate each other.
    const holder = owner.get(stem);
    if (holder !== undefined && holder !== entry.url) {
      throw new Error(
        `lighthouse report name clash: ${holder} and ${entry.url} both map to ${stem}`,
      );
    }
    owner.set(stem, entry.url);
    const htmlPath = `${stem}.report.html`;
    const jsonPath = `${stem}.report.json`;
    await cp(join(from, basename(entry.htmlPath)), join(to, htmlPath));
    await cp(join(from, basename(entry.jsonPath)), join(to, jsonPath));
    renamed.set(entry, { ...entry, htmlPath, jsonPath });
  }

  const result = manifest.map((entry) => renamed.get(entry) as ManifestEntry);
  await writeFile(join(to, "manifest.json"), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

export async function assembleReports({
  root,
  out,
  lighthouse = true,
}: {
  root: string;
  out: string;
  lighthouse?: boolean;
}) {
  for (const path of lighthouse ? [...REQUIRED, LIGHTHOUSE_REQUIRED] : REQUIRED) {
    if (!(await exists(join(root, path)))) {
      throw new Error(`missing report input: ${path}`);
    }
  }

  await mkdir(join(out, "tests"), { recursive: true });
  await cp(join(root, "coverage/junit-unit.xml"), join(out, "tests/unit.xml"));
  await cp(join(root, "playwright-report/junit.xml"), join(out, "tests/e2e.xml"));

  await cp(join(root, "coverage/html"), join(out, "coverage"), { recursive: true });
  await cp(join(root, "coverage/lcov.info"), join(out, "coverage/lcov.info"));
  await cp(join(root, "coverage/coverage.xml"), join(out, "coverage/coverage.xml"));

  await writeFile(
    join(out, "tests/index.html"),
    renderIndex("Test results", [
      { label: "Unit tests (JUnit XML)", href: "unit.xml" },
      { label: "End-to-end tests (JUnit XML)", href: "e2e.xml" },
    ]),
  );
  if (lighthouse) {
    const runs = await stabiliseLighthouse({
      from: join(root, "lighthouse-report"),
      to: join(out, "lighthouse"),
    });
    const pages = runs.map((run) => run.htmlPath).sort();
    await writeFile(
      join(out, "lighthouse/index.html"),
      renderIndex(
        "Lighthouse",
        pages.map((name) => ({ label: name, href: name })),
      ),
    );
  }
  await writeFile(
    join(out, "index.html"),
    renderIndex("Reports", [
      { label: "Test results", href: "tests/" },
      { label: "Coverage", href: "coverage/" },
      { label: "Coverage (Cobertura XML)", href: "coverage/coverage.xml" },
      ...(lighthouse ? [{ label: "Lighthouse", href: "lighthouse/" }] : []),
    ]),
  );
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const lighthouse = !args.includes("--no-lighthouse");
  const out = args.find((arg) => !arg.startsWith("--"));
  if (!out) {
    console.error("usage: bun scripts/assemble-reports.ts [--no-lighthouse] <out-dir>");
    process.exit(2);
  }
  await assembleReports({ root: process.cwd(), out, lighthouse });
}
