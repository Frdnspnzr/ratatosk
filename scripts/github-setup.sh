#!/bin/sh
# Creates the pull request labels the release notes are grouped by (docs/operations/releasing.md).
# Run inside the clone after `gh auth login`; safe to run again (labels are updated in place).
#
#   scripts/github-setup.sh
set -eu

label() { # label <name> <color> <description>
  gh label create "$1" --color "$2" --description "$3" --force > /dev/null
  echo "✓ $1"
}

# GitHub's defaults that the scheme replaces.
for old in bug documentation enhancement wontfix; do
  gh label delete "$old" --yes > /dev/null 2>&1 || true
done

label "type: feature" 1d76db "New functionality"
label "type: bug" d73a4a "Something doesn't work as intended"
label "type: documentation" 0075ca "Documentation only"
label "type: security" b60205 "Vulnerability or hardening"
label "type: chore" c5def5 "Maintenance, refactoring, CI, dependencies"
label "skip-changelog" ededed "Leave out of the release notes"
