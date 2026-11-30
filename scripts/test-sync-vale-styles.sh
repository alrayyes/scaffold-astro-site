#!/usr/bin/env bash
# Cases for sync-vale-styles.sh, with a fake vale so none of them needs a network.
set -euo pipefail

cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/scripts" "$tmp/bin"
cp scripts/sync-vale-styles.sh "$tmp/scripts/"

# Records each call, and fetches what a real `vale sync` would unless told to fail.
cat >"$tmp/bin/vale" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >>calls
[ -z "${FAKE_VALE_FAILS:-}" ] || exit 1
mkdir -p styles/Google styles/proselint
sed -n 's/^Packages = //p' .vale.ini >styles/Google/release
FAKE
chmod +x "$tmp/bin/vale"

failed=0

pin() { printf 'StylesPath = styles\nPackages = %s\n' "$1" >"$tmp/.vale.ini"; }

sync_styles() { PATH="$tmp/bin:$PATH" "$tmp/scripts/sync-vale-styles.sh" >/dev/null; }

# $1: what is being checked, $2: expected number of `vale sync` calls so far
expect_calls() {
  local got=0
  [ ! -f "$tmp/calls" ] || got=$(wc -l <"$tmp/calls")
  if [ "$got" -ne "$2" ]; then
    echo "FAIL: $1: want $2 calls to vale, got $got"
    failed=1
  fi
}

pin one
sync_styles
expect_calls "a fresh checkout fetches" 1

sync_styles
expect_calls "matching styles need no network" 1

pin two
touch "$tmp/styles/Google/dropped-upstream.yml"
sync_styles
expect_calls "a changed pin fetches again" 2
if [ -e "$tmp/styles/Google/dropped-upstream.yml" ]; then
  echo "FAIL: a file from the old release survived"
  failed=1
fi

rm "$tmp/styles/.vale-packages"
sync_styles
expect_calls "styles of unknown release are fetched again" 3

rm -r "$tmp/styles/proselint"
sync_styles
expect_calls "a missing style is fetched again" 4

pin three
if FAKE_VALE_FAILS=1 sync_styles; then
  echo "FAIL: a failed fetch exited 0"
  failed=1
fi
sync_styles
expect_calls "a failed fetch is retried" 6

exit "$failed"
