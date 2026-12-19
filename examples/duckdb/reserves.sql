-- Bind two lists of validated reserves. Only compare matching Ethereum contracts.
WITH latest AS (
    SELECT unnest($latest, max_depth := 2)
), baseline AS (
    SELECT unnest($baseline, max_depth := 2) WHERE $compare
)
SELECT
    coalesce(l.asset, b.asset) AS asset,
    coalesce(l.symbol, b.symbol) AS symbol,
    b.symbol AS prior_symbol,
    l.decimals AS decimals,
    b.decimals AS prior_decimals,
    CASE
        WHEN NOT $compare THEN 'snapshot'
        WHEN b.asset IS NULL THEN 'only_in_latest'
        WHEN l.asset IS NULL THEN 'only_in_baseline'
        WHEN l.decimals <> b.decimals OR l.symbol <> b.symbol THEN 'metadata_changed'
        WHEN l.flags <> b.flags THEN 'flags_changed'
        ELSE 'same_flags'
    END AS comparison,
    l.flags AS flags,
    b.flags AS prior_flags,
    l.liquidity AS liquidity,
    b.liquidity AS prior_liquidity,
    CASE WHEN l.asset IS NOT NULL THEN
        'https://www.bitpont.com/earn/ethereum/sparklend/markets/ethereum/' || l.asset || '/'
    END AS market
FROM latest l FULL OUTER JOIN baseline b ON l.asset = b.asset
ORDER BY comparison, symbol, asset;
