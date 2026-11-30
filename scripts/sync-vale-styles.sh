#!/usr/bin/env bash
# Fetches Vale's style packages, and again whenever the pins in .vale.ini change.
#
# Vale ships no opinions of its own; the styles it checks against are downloaded
# rather than committed. A checkout that only fetched the missing ones kept its
# first releases for good, and disagreed with CI after a pin moved.
set -euo pipefail

cd "$(dirname "$0")/.."

packages=$(grep -E '^[[:space:]]*Packages[[:space:]]*[=:]' .vale.ini)
# The Packages line the downloaded styles came from.
stamp=styles/.vale-packages

if [ -d styles/Google ] && [ -d styles/proselint ] &&
  [ -f "$stamp" ] && [ "$(cat "$stamp")" = "$packages" ]; then
  exit 0
fi

echo "Fetching Vale's style packages"
# Cleared first, so a rule the new release dropped doesn't linger and a failed
# fetch can't leave the old release behind looking current.
rm -rf styles/Google styles/proselint "$stamp"
vale sync
printf '%s\n' "$packages" >"$stamp"
