-- Redash Query Results (SQLite with JSON support). Replace query_123 with the saved JSON query's ID.
-- One row per check. The current, still-changing candle never enters the return calculation.
WITH clock AS (
  SELECT CAST(strftime('%s','now') AS INTEGER) AS now_s
), source AS (
  -- SQLite gives repeated names a suffix, leaving the first occurrence available.
  -- If an envelope field is absent, its NULL fallback takes that name.
  SELECT q.*, NULL AS resource, NULL AS state, NULL AS freshness, NULL AS observedAt,
         NULL AS servedAt, NULL AS data_network, NULL AS data_market, NULL AS data_symbol,
         NULL AS data_interval, NULL AS data_stale, NULL AS data_at, NULL AS data_candles
  FROM query_123 AS q
), snapshot AS (
  SELECT q.*, now_s / 3600 * 3600 AS cutoff,
         CASE WHEN resource = 'gmx.chart' AND state = 'available' AND freshness = 'observed'
           AND data_network = 'arbitrum' AND data_market = 'btc' AND data_symbol = 'BTC'
           AND data_interval = '1h' AND data_stale = 0 AND data_at = observedAt
           AND typeof(observedAt) = 'integer' AND typeof(servedAt) = 'integer'
           AND observedAt BETWEEN (now_s - 600) * 1000 AND now_s * 1000 + 30000
           AND servedAt BETWEEN observedAt AND now_s * 1000 + 30000
           AND observedAt / 3600000 = now_s / 3600
         THEN 1 ELSE 0 END AS recent
  FROM source AS q CROSS JOIN clock
), series AS (
  SELECT cutoff, CASE WHEN j.type = 'object' THEN j.value ELSE '{}' END AS bar
  FROM snapshot, json_each(CASE WHEN json_valid(data_candles) THEN
         CASE WHEN json_type(data_candles) = 'array' THEN data_candles END END) AS j
  WHERE recent = 1
), bars AS (
  SELECT cutoff, bar, json_extract(bar,'$.time') AS t, json_extract(bar,'$.open') AS o,
         json_extract(bar,'$.high') AS h, json_extract(bar,'$.low') AS l,
         json_extract(bar,'$.close') AS c
  FROM series
), checks AS (
  SELECT MIN(CASE WHEN typeof(t) = 'integer' AND t > 0 AND t % 3600 = 0 AND t <= cutoff
             AND json_type(bar,'$.open') IN ('integer','real') AND json_type(bar,'$.close') IN ('integer','real')
             AND json_type(bar,'$.high') IN ('integer','real') AND json_type(bar,'$.low') IN ('integer','real')
             AND l > 0 AND h < 1e308 AND l <= min(o,c) AND h >= max(o,c)
           THEN 1 ELSE 0 END) AS valid,
         COUNT(*) = COUNT(DISTINCT t) AS unique_times,
         COUNT(CASE WHEN t BETWEEN cutoff - 25*3600 AND cutoff - 3600 THEN 1 END) AS hours,
         MAX(CASE WHEN t = cutoff - 3600 THEN c END) AS last_price,
         MAX(CASE WHEN t = cutoff - 25*3600 THEN c END) AS earlier_price
  FROM bars
), verdict AS (
  SELECT *, CASE
    WHEN (SELECT count(*) FROM snapshot) <> 1 THEN 'unexpected response count'
    WHEN (SELECT recent FROM snapshot) <> 1 THEN 'stale or unavailable'
    WHEN valid IS NOT 1 OR unique_times <> 1 THEN 'invalid or duplicate candles'
    WHEN hours <> 25 THEN 'incomplete 24h window'
    WHEN (1.0 * last_price / earlier_price) NOT BETWEEN 1e-306 AND 1e306 THEN 'invalid price ratio'
    ELSE 'ready' END AS status
  FROM checks
)
SELECT status,
       datetime((SELECT observedAt FROM snapshot) / 1000, 'unixepoch') AS observed_utc,
       CASE WHEN status = 'ready' THEN datetime((SELECT cutoff FROM snapshot),'unixepoch') END AS closed_through_utc,
       CASE WHEN status = 'ready' THEN last_price END AS btc_usd_close,
       CASE WHEN status = 'ready' THEN round(100.0 * (1.0 * last_price / earlier_price - 1), 2) END AS change_24h_pct,
       'https://www.bitpont.com/perps/arbitrum/btc/' AS market_url
FROM verdict;
