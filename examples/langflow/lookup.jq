if .status_code != 200 or .result.resource != "bridge.tokens" then
  error("Check the API response status. No token data was used.")
else . end
| if (.source | startswith("https://www.bitpont.com/api/v1/read/bridge.tokens?") | not) or
     (.source | split("?") | length) != 2 or
     (.source | split("?")[1] | split("&") | map(split("=")[0]) | sort) != ["chainId","q"]
  then error("Use exactly one chainId and one q parameter.") else . end
| (.source | [capture("[?&]chainId=evm(%3A|%3a|:)(?<id>[0-9]{1,15})(&|$)") | .id]) as $ids
| (.source | [capture("[?&]q=(?<sym>[A-Za-z0-9.]{1,20})(&|$)") | .sym]) as $queries
| if ($ids | length) != 1 or ($queries | length) != 1 then
    error("Use a single EVM chain ID and a simple token ticker.") else . end
| ("evm:" + $ids[0]) as $chain | $queries[0] as $symbol
| .result
| if (.state != "partial" and .state != "available") or (.data.tokens | type) != "array" then
    error("Token lookup unavailable.") else . end
| if any(.data.tokens[]; .chainId != $chain) then error("Unexpected chain in response.") else . end
| [.data.tokens[] | select(.symbol == $symbol)] as $hits
| if any($hits[]; (.address | type) != "string" or (.address | length) != 42 or (.address | test("^0x[0-9A-Fa-f]{40}$") | not)
    or (.isNative | type) != "boolean" or (.decimals | type) != "number"
    or .decimals < 0 or .decimals > 255 or .decimals != (.decimals | floor))
  then error("Check the matching metadata before comparing tokens.") else . end
| ($hits | group_by([.isNative, (.address | ascii_downcase)])) as $groups
| ($groups | map(select((map(.decimals) | unique | length) > 1)) | length) as $conflicts
| {
  chain: $chain, ticker: $symbol, returned: (.data.tokens | length), exact: ($hits | length),
  unique_count: ($groups | length), conflicts: $conflicts,
  coverage: (if .state == "partial" or .data.isPartial then "partial" else "available" end),
  freshness: (if .freshness == "observed" or .freshness == "fresh" or .freshness == "stale" then .freshness else "unknown" end),
  summary: (if $conflicts > 0 then "Conflicting decimal counts. Stop and verify with the issuer."
    elif ($groups | length) > 1 then "Ambiguous ticker. Compare the chain, address and native flag."
    elif ($groups | length) == 1 then "One returned identity. Confirm it with the issuer."
    else "No exact match in the returned rows." end),
  details: ($groups | sort_by([(.[0].isNative | not), .[0].address]) | .[:20]
    | map("- " + (if .[0].isNative then "Native" else "Contract" end)
      + " · \u0060" + (.[0].address | ascii_downcase) + "\u0060 · decimals "
      + (map(.decimals) | unique | map(tostring) | join(", "))) | join("\n")),
  suffix: (if ($groups | length) > 20 then "Showing the first 20 identities." else "" end)
}
