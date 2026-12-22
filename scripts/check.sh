#!/usr/bin/env bash
# One entry point for "is this change OK?": the Crew Task Runner runs it after
# every agent step (taskrunner.test_command), and agents' work must pass it.
# The CI workflow runs the same script. Owner-only: agents must not edit it.
#
# cargo fmt --check is not here yet: main is not formatted. Add it after one
# owner commit that runs `cargo fmt --all`.
set -euo pipefail
cd "$(dirname "$0")/.."

step() { echo; echo "==> $*"; }
yarn1() { npx --yes yarn@1.22.22 --cwd frontend "$@"; }

step "cargo clippy"
cargo clippy --locked --all-targets -q -- -D warnings

step "cargo test"
cargo test --locked -q

step "yarn install"
yarn1 install --frozen-lockfile --silent

step "frontend type check"
yarn1 tsc --noEmit

# Vitest unit tests only. The Playwright smoke test is not run here: the Crews
# have no headless browser, so CI runs the smoke test instead.
if [[ -f frontend/package.json ]]; then
  step "frontend unit tests"
  yarn1 test
fi

# Built into a scratch folder: frontend/dist is committed, and a check must
# leave the worktree as it found it.
step "frontend build"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
yarn1 vite build --outDir "$out" --emptyOutDir --logLevel warn

echo
echo "All checks passed."
