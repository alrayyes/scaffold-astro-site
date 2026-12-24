# scaffold-astro-site

[![CI](https://github.com/alrayyes/scaffold-astro-site/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/alrayyes/scaffold-astro-site/actions/workflows/ci.yml)
[![Codecov](https://codecov.io/gh/alrayyes/scaffold-astro-site/graph/badge.svg)](https://codecov.io/gh/alrayyes/scaffold-astro-site)
[![release](https://img.shields.io/github/v/release/alrayyes/scaffold-astro-site?sort=semver)](https://github.com/alrayyes/scaffold-astro-site/releases/latest)
[![licence](https://img.shields.io/badge/licence-unlicensed-lightgrey)](LICENSE)

A GitHub template for a static `Astro` site, deployed to Cloudflare. Run `gh repo
create my-real-site --template alrayyes/scaffold-astro-site` and you get a
site with the conventions already wired in — pinned tooling, Biome linting,
dead-code checks, an accessibility-tested Playwright suite, prose linting,
secret scanning, and release automation — rather than a blank directory and a
checklist to work through by hand.

It isn't a real site on its own. The one page it has, a form that greets a
name back, exists so the whole chain — the page, its tests, hooks, CI — has
something real to run against. Replace it with your first real page and
delete this paragraph.

## Requirements

- **[bun](https://bun.sh) 1.3.x** — pinned below 1.4 in `package.json`'s
  `packageManager` field, since Dependabot's bundled bun updater can't yet
  read the newer lockfile format. It's the runtime, the test runner, the
  package manager for the linter, and the [lefthook](https://lefthook.dev)
  that runs the git hooks.
- No external services to build or test locally — `bun run build` writes a
  plain static site to `dist/` that any static host can serve. A Cloudflare
  account is only needed to actually deploy it (see Deployment below).

## Installation

```sh
git clone https://github.com/alrayyes/scaffold-astro-site.git
cd scaffold-astro-site
bun install
```

## Usage

```sh
bun run dev       # local dev server, http://localhost:4321
bun run build     # writes the static site to dist/
bun run preview   # serves the build through wrangler — what the real deploy runs
```

## Deployment

This scaffold ships a `wrangler.jsonc` in static-assets mode: no Worker
script, no adapter, just `dist/` served directly by Cloudflare Workers —
the same shape as this account's other `Astro`/Cloudflare sites
(`movie-planner-web`, `washy-washy-web`).

`public/_headers` is copied into `dist/` and read by Cloudflare. It marks
everything under `/_astro/` (fingerprinted by `Astro`) as `immutable` for a
year. HTML keeps Cloudflare's default of checking with the server on every
request.

The same file sends the baseline security headers on every response: a
Content-Security-Policy (scripts from `'self'` only, no framing), HSTS, a
same-origin Cross-Origin-Opener-Policy and `X-Frame-Options: DENY`. Because
`script-src` has no `'unsafe-inline'`, `astro.config.mjs` sets
`vite.build.assetsInlineLimit` to 0 so scripts always ship as files. Add any
third-party origin a site needs to the matching CSP directive. The HSTS
`preload` directive is left out on purpose: it commits the domain to the
browsers' built-in HSTS list, so add it per site once that's wanted.

`src/pages/404.astro` builds to `404.html`, and `not_found_handling` in
`wrangler.jsonc` makes Cloudflare serve it, with a 404 status, for any path
that matches no file. `e2e/not-found.spec.ts` checks the status, the heading
and the way back home. A static site has no server-side 500, so there's no
`500.astro` here; add one if the site starts rendering on demand.

`e2e/headers.spec.ts` checks the cache and security headers against the
wrangler server, so a changed `_headers` fails CI.

The deploy itself isn't a step in this repo's own CI. Cloudflare's own
GitHub integration is what actually builds and deploys a project stamped
from this template — connected once, on the Cloudflare dashboard, against
the real repo a site lives in, watching pushes to `main` for production and
opening a preview deployment per pull request. That's a per-project,
dashboard-side setup this template can't do on your behalf (it needs a real
Cloudflare account and project to point at), which is also why `release.yml`
only tags versions and never runs `wrangler deploy` itself: doing so would
just be a second, unattended way to ship the same build Cloudflare's
integration already ships on its own.

`wrangler deploy`/`wrangler versions upload` (the `deploy`/`deploy:version`
scripts) stay available for a manual or CI-driven deploy instead, if a
project stamped from this template ever wants that instead of the GitHub
integration — see [Cloudflare's Workers docs](https://developers.cloudflare.com/workers/wrangler/).

## Reports

CI publishes this project's test, coverage, and Lighthouse reports to GitHub
Pages, from the same workflow that gates the code. For a repo called `my-site`
under `alrayyes` they're at `https://apis.ryankes.eu/my-site/reports/`:

- `tests/`: the unit (`unit.xml`) and end-to-end (`e2e.xml`) results as JUnit
  XML.
- `coverage/`: an HTML view, `coverage.xml` (Cobertura) and `lcov.info`.
- `lighthouse/` (written by a push to `main` only; a pull request skips the
  audit, since every assertion is warn-level and nothing could fail it):
  `<page>.report.html` and `<page>.report.json` for each audited
  page, plus `manifest.json`. `<page>` is the page's path with anything but
  letters, digits, `.` and `_` turned into `-`, and a non-ASCII character
  written as `_` and its hex code (`/café` is `caf_e9`). A name that would be
  too long for a file system is cut and ends in a hash. The names carry no
  timestamp, so a link or a cached manifest stays valid across deploys. Extra
  runs of a page are `<page>-2.report.html` and so on. Two pages that flatten
  to the same name (`/a/b` and `/a-b`) fail the assembly rather than overwrite
  each other.

Every pull request assembles them, so a broken step fails before the merge,
but only a push to the default branch deploys. After the deploy, a step
fetches `coverage.xml` from the live URL.

Two things to know in a generated repo. Set Settings, Pages, Source to GitHub
Actions once, or the deploy job fails. And if the repo is a user site
(`<owner>.github.io`), the reports are at `/reports/` with no repo-name
prefix: the workflow reads the URL Pages reports, so it needs no change.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the toolchain, the hooks, and how
a change gets reviewed and released.

## Actions event policy

The workflows here use `pull_request_target`. GitHub's default Actions policy
has blocked that event on public repositories relying on the default since
2026-12-02
([changelog](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/)).
A public repository made from this
template needs its own policy allowing the events its workflows use, or those
workflows end in `startup_failure`:

```sh
gh api -X POST repos/<owner>/<repo>/actions/policies --input - <<'JSON'
{"name":"allow-pull_request_target","enforcement":"active",
 "rules":[{"type":"restrict_action_events",
           "parameters":{"allowed_events":["pull_request_target","pull_request","push","schedule","workflow_dispatch"]}}]}
JSON
```

`allowed_events` is an allow-list, so any event left out stops firing. Trim or
extend the example to match the `on:` of the repository's own workflows. Changing
an existing policy through the API (`PUT`) returned 404 for the owner's token, so
edit it in the UI under Settings > Actions > Policies. See the
[GitHub docs](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target).

## Licence

No licence has been chosen yet — see [`LICENSE`](LICENSE). Pick one before a
project stamped from this template goes anywhere public.
