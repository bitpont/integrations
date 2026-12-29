#!/usr/bin/env bash
# Keep the optional SDK and simulated DOM out of the Partner Kit.
set -euo pipefail
cd "$(dirname "$0")/.."
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
cp examples/usdc-funding/{funding,source-panel,erc20-request,wagmi}.mjs "$fixture/"
cp tests/wagmi-funding.mjs "$fixture/check.mjs"
cd "$fixture"
printf '{"private":true}\n' > package.json
npm install --ignore-scripts --no-save --no-audit --no-fund --no-package-lock @wagmi/core@3.6.10 viem@2.58.15 jsdom@26.1.0 @x402/core@2.35.0
node --test --test-timeout=10000 check.mjs
