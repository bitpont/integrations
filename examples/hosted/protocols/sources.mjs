// Public, wallet-free reads only. A page is not necessarily a venue's full inventory.
const site = 'https://www.bitpont.com'
function api(title, path, page, list, key, label, fields) {
  return { title, resource: path.split('?')[0], url: site + '/api/v1/read/' + path,
    page: site + page, list, key, label, fields }
}

export const sources = {
  hyperliquid: api('Hyperliquid perps', 'hyperliquid.markets', '/perps/hyperliquid/',
    'markets', 'key', 'label', ['coin', 'kind', 'dex', 'mark', 'funding', 'stale', 'delisted']),
  'btc-book': api('Hyperliquid BTC book', 'hyperliquid.book?market=perp%3A0',
    '/perps/hyperliquid/btc/', 'levels', 'market', 'coin', []),
  phoenix: { title: 'Phoenix on Solana', page: site + '/perps/markets/phoenix/',
    url: site + '/perps/markets/phoenix/index.md', resource: null },
  ostium: api('Ostium', 'ostium.markets', '/perps/ostium/',
    'rows', 'pairId', 'from', ['from', 'to', 'feed', 'listed']),
  boros: api('Boros', 'boros.markets', '/derivatives/boros/markets/',
    'markets', 'marketId', 'name', ['address', 'maturity', 'isolatedOnly']),
  derive: api('Derive options', 'options.contracts?currency=BTC&limit=5', '/options/',
    'items', 'instrument_name', 'instrument_name', ['tick_size', 'is_active', 'scheduled_deactivation']),
  jupiter: api('Jupiter Lend vaults', 'jupiter-lending.vaults', '/earn/solana/borrow/',
    'vaults', 'id', 'collateral', ['debt', 'vaultAddress', 'registeredMarket']),
  solana: api('Solana Earn', 'solana-earn.products', '/earn/solana/',
    'products', 'id', 'name', ['provider', 'providerName', 'asset', 'symbol', 'rate']),
  marinade: api('Marinade', 'marinade.state', '/earn/solana/marinade/',
    null, 'mint', 'provider', ['program', 'supply', 'paused']),
  aave: api('Aave on Ethereum', 'aave.reserve?network=ethereum', '/earn/ethereum/aave/usdc/',
    null, 'asset', 'symbol', ['chainId', 'pool', 'apy', 'decimals']),
  morpho: api('Morpho on Base', 'morpho.markets?network=base', '/earn/base/borrow/',
    'markets', 'id', 'id', ['network', 'params', 'loan', 'collateral']),
  pendle: api('Pendle on Ethereum', 'pendle.markets?network=ethereum', '/earn/pendle/markets/ethereum/',
    'markets', 'address', 'name', ['protocol', 'expiry', 'impliedApy']),
  spark: api('SparkLend', 'sparklend.markets', '/earn/ethereum/sparklend/',
    'rows', 'asset', 'symbol', ['decimals', 'receipt']),
  fluid: api('Fluid Credit', 'fluid-credit.markets', '/earn/ethereum/fluid-credit/',
    'rows', 'vault', 'vaultId', ['supported', 'reason', 'collateral', 'debt']),
  llamalend: api('Curve LlamaLend', 'llamalend.markets', '/earn/ethereum/llamalend/',
    'rows', 'vault', 'index', ['asset', 'collateral', 'controller']),
  gmx: api('GMX on Arbitrum', 'gmx.markets', '/perps/arbitrum/',
    'markets', 'address', 'symbol', ['id', 'index', 'long', 'short'])
}

// Kept self-contained so Node-RED and Postman run the same checks as the CLI.
export function readPage(source, text) {
  const check = (v, message) => { if (!v) throw new Error(source.title + ': ' + message) }
  const base = { source: source.title, url: source.url, page: source.page, fetchedAt: new Date().toISOString() }
  if (source.resource === null) {
    // Phoenix is published in Bitpont's Markdown directory. Never infer the venue
    // of a different resource, or interpret rounded directory prices as quotes.
    const expected = text.match(/Browse ([0-9]+) contracts/)
    const rows = []
    for (const line of text.split('\n')) {
      if (!/^\|\s*\d+\s*\|/.test(line)) continue
      const match = line.match(/^\|\s*\d+\s*\|\s*\[([^\]\n]+)\]\(<(https:\/\/www\.bitpont\.com\/perps\/markets\/[a-z0-9-]+\/)>\)\s*\|\s*Phoenix Solana\s*\|/)
      check(match, 'unexpected Phoenix contract or link')
      rows.push({ id: match[2], label: match[1], page: match[2], fields: { venue: 'Phoenix', network: 'Solana' } })
    }
    check(expected && rows.length > 0 && rows.length === Number(expected[1]) &&
      new Set(rows.map(r => r.id)).size === rows.length, 'incomplete or changed directory')
    return { ...base, kind: 'directory', observedAt: null, next: null, rows }
  }

  const result = JSON.parse(text)
  check(result.resource === source.resource && result.state === 'available', 'wrong or unavailable resource')
  const data = result.data
  check(data && data.stale !== true && result.freshness !== 'stale', 'missing or stale response')
  const meta = { ...base, kind: 'api', observedAt: result.observedAt ?? null,
    freshness: result.freshness ?? null, next: result.pagination?.next ?? data.nextCursor ?? data.nextPage ?? null,
    unavailable: data.unavailable ?? data.failures ?? [], complete: data.complete ?? null,
    providers: data.providers ?? [] }

  if (source.resource === 'hyperliquid.book') {
    check(data.market === 'perp:0' && data.coin === 'BTC', 'unexpected book identity')
    check(data.levels?.length === 2, 'missing side')
    const rows = []
    for (const [index, side] of ['bid', 'ask'].entries()) {
      const levels = data.levels[index]
      check(Array.isArray(levels) && levels.length, 'empty ' + side)
      levels.forEach((v, i) => {
        for (const value of [v.px, v.sz]) check(typeof value === 'string' &&
          /^\d+(?:\.\d+)?$/.test(value) && /[1-9]/.test(value), 'unexpected level')
        rows.push({ id: 'perp:0/' + side + '/' + i, label: 'BTC ' + side, page: source.page,
          fields: { market: data.market, side, level: i, px: v.px, sz: v.sz, time: data.time } })
      })
    }
    return { ...meta, rows }
  }

  const items = source.list ? data[source.list] : [data]
  check(Array.isArray(items) && items.length, 'empty page')
  const rows = items.map(item => {
    const id = item[source.key]
    check((typeof id === 'string' && id.trim()) || Number.isSafeInteger(id), 'missing identifier')
    const fields = {}
    for (const field of source.fields) if (Object.hasOwn(item, field)) fields[field] = item[field]
    return { id: String(id), label: String(item[source.label] ?? id), page: source.page, fields }
  })
  check(new Set(rows.map(r => r.id)).size === rows.length, 'duplicate identifier')
  return { ...meta, rows }
}
