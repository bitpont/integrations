#!/usr/bin/env bash
# Keep the optional wallet SDK and DOM simulation outside the Partner Kit.
set -euo pipefail
cd "$(dirname "$0")/.."
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
cp examples/usdc-funding/{funding,source-panel,erc20-request,ethers-gas}.mjs "$fixture/"
cp tests/ethers-gas.mjs "$fixture/check.mjs"
cd "$fixture"
printf '{"private":true}\n' > package.json
npm install --ignore-scripts --no-save --no-audit --no-fund --no-package-lock ethers@6.18.0 jsdom@26.1.0
node --test --test-timeout=10000 check.mjs
