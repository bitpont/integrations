#!/usr/bin/env bash
# Run the official SDK codecs against local fixtures outside the Partner Kit.
set -euo pipefail
cd "$(dirname "$0")/.."
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
cp examples/usdc-funding/{funding,solana-pay,solana-wallet,source-panel,solana-mpp}.mjs "$fixture/"
cp tests/solana-wallet.mjs "$fixture/check.mjs"
cd "$fixture"
printf '{"private":true}\n' > package.json
npm install --ignore-scripts --no-save --no-audit --no-fund --no-package-lock @solana/kit@8.6.0 @solana-program/token@0.19.0 mppx@0.24.3 jsdom@26.1.0
node --test check.mjs
