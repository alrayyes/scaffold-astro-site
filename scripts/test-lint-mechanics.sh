#!/usr/bin/env bash
# lint-mechanics.sh checks the whole tree when run bare (CI), and only the
# Markdown it is given when the pre-push hook passes the pushed files, so a push
# that changed one document doesn't start a JVM over all of them. A fake
# ltex-cli-plus records what it was handed. The hook's glob is checked
# statically.
set -euo pipefail

# A hook run from a linked worktree exports GIT_DIR, and git obeys it over the
# directory it is told to work in, so the git commands below would hit the real
# repository.
for var in $(git rev-parse --local-env-vars); do unset "$var"; done

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

failed=0
fail() {
  echo "FAIL: $1"
  failed=1
}

# The script looks for the real binary under a cache keyed by its own pinned
# version; read that version rather than repeating it here.
version=$(sed -n 's/^VERSION=//p' "${SCRIPT:-$root/scripts/lint-mechanics.sh}")
home="$tmp/cache/ltex-ls-plus/$version/ltex-ls-plus-$version"
mkdir -p "$home/bin" "$home/jdk-21" "$tmp/repo/scripts"
fake="$home/bin/ltex-cli-plus"
cat >"$fake" <<FAKE
#!/usr/bin/env bash
printf '%s\n' "\$@" | grep -v '^--' >"$tmp/seen"
FAKE
chmod +x "$fake"
cp "${SCRIPT:-$root/scripts/lint-mechanics.sh}" "$tmp/repo/scripts/lint-mechanics.sh"

cd "$tmp/repo"
git init -q
echo '{}' >.ltex.json
for f in README.md docs.md CHANGELOG.md .claude/x.md openspec/changes/x.md openspec/specs/y.md; do
  mkdir -p "$(dirname "$f")"
  echo hi >"$f"
done
echo hi >docs.md.bak
git add -A

# run [args…]: what the fake ltex saw, space-joined and sorted.
run() {
  rm -f "$tmp/seen"
  set +e
  XDG_CACHE_HOME="$tmp/cache" scripts/lint-mechanics.sh "$@" >/dev/null 2>&1
  echo "$?" >"$tmp/status"
  set -e
  if [ -f "$tmp/seen" ]; then LC_ALL=C sort "$tmp/seen" | tr '\n' ' '; else echo none; fi
}

all="README.md docs.md "
[ "$(run)" = "$all" ] || fail "bare run is not the whole tree minus exclusions: $(run)"
[ "$(run docs.md)" = "docs.md " ] || fail "a pushed file is not the only one checked: $(run docs.md)"
[ "$(run docs.md src/main.ts)" = "docs.md " ] || fail "a non-Markdown file reached ltex: $(run docs.md src/main.ts)"
[ "$(run CHANGELOG.md .claude/x.md openspec/changes/x.md openspec/specs/y.md)" = "none" ] || fail "excluded files were checked"
[ "$(run README.md docs.md)" = "README.md docs.md " ] || fail "only one of two pushed files was checked: $(run README.md docs.md)"
[ "$(run docs.md.bak)" = "none" ] || fail "a file that merely contains a Markdown name was checked"
run CHANGELOG.md >/dev/null
[ "$(cat "$tmp/status")" = 0 ] || fail "a push with no prose must exit 0"
[ "$(run README.md .ltex.json)" = "$all" ] || fail "Markdown plus .ltex.json did not check the whole tree: $(run README.md .ltex.json)"
[ "$(run docs.md scripts/lint-mechanics.sh)" = "$all" ] || fail "Markdown plus the script did not check the whole tree"
[ "$(run .ltex.json)" = "$all" ] || fail "a config-only push did not check the whole tree: $(run .ltex.json)"
[ "$(run scripts/lint-mechanics.sh)" = "$all" ] || fail "a script-only push did not check the whole tree"

cd "$root"
job=$(awk '/^    - name: mechanics$/{p=1;print;next} /^    - (name|run):/{p=0} p' lefthook.yml)
grep -q 'glob:' <<<"$job" || fail "the mechanics hook has no glob, so every push starts a JVM"
grep -Fq '{push_files}' <<<"$job" || fail "the mechanics hook does not pass the pushed files"
grep -Fq '.ltex.json' <<<"$job" || fail "the mechanics hook ignores a change to .ltex.json"
grep -Fq 'lint-mechanics.sh' <<<"$job" || fail "the mechanics hook does not run lint-mechanics.sh"

# A hook's environment points git at the repository being pushed. These cases
# may not touch it: here a throwaway one stands in.
if [ -z "${LINT_TEST_IN_HOOK:-}" ]; then
  decoy="$tmp/decoy"
  git init -q "$decoy"
  echo kept >"$decoy/kept"
  git -C "$decoy" add kept
  git -C "$decoy" -c user.name=t -c user.email=t@example.invalid -c commit.gpgsign=false commit -qm kept
  snapshot() {
    cat "$decoy/.git/config"
    git -C "$decoy" for-each-ref
    git -C "$decoy" ls-files --stage
  }
  before=$(snapshot)
  LINT_TEST_IN_HOOK=1 GIT_DIR="$decoy/.git" "$root/scripts/test-lint-mechanics.sh" >/dev/null 2>&1 || fail "the cases fail under a hook's GIT_DIR"
  [ "$(snapshot)" = "$before" ] || fail "the cases changed the repository a hook's GIT_DIR names"
fi

exit "$failed"
