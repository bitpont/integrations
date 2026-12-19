#!/bin/sh
# Read one public bridge token catalogue, with no redirects or automatic retries.
set -eu
chain=${1-5042}
ticker=${2-USDC}
case "$chain" in ''|*[!0-9]*) echo 'Expected a numeric EVM chain ID' >&2; exit 2 ;; esac
case "$ticker" in ''|*[!a-zA-Z0-9.]*) echo 'Expected a simple ticker' >&2; exit 2 ;; esac
if [ "$#" -gt 2 ] || [ "${#chain}" -gt 15 ] || [ "${#ticker}" -gt 20 ]; then
  echo 'Usage: sh inspect.sh [chain ID] [ticker]' >&2
  exit 2
fi
root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
url="https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm%3A${chain}&q=${ticker}"
json=$(curl --fail --silent --show-error --max-time 25 --max-filesize 2000000 \
  --header 'Accept: application/json' --write-out '\n%{http_code}' "$url")
status=$(printf '%s\n' "$json" | tail -n 1)
[ "$status" = 200 ] || { echo "Unexpected HTTP status $status" >&2; exit 1; }
input=$(printf '%s\n' "$json" | sed '$d' | jq -e -s --arg source "$url" '
  if length == 1 then {status_code: 200, source: $source, result: .[0]}
  else error("Expected one JSON response") end')
printf '%s\n' "$input" | jq -e -f "$root/lookup.jq"
