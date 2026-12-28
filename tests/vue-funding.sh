#!/usr/bin/env bash
# Keep the Vue peer dependency and the simulated DOM out of the Partner Kit.
set -euo pipefail
cd "$(dirname "$0")/.."
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
cp examples/usdc-funding/{vue,source-panel,funding}.mjs tests/vue-funding.mjs "$fixture/"
cd "$fixture"
printf '{"private":true}\n' > package.json
npm install --ignore-scripts --no-save --no-audit --no-fund --no-package-lock vue@3.5.13 jsdom@26.1.0
node vue-funding.mjs
