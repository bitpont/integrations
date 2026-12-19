// A symbol can identify a native balance and several unrelated contracts.
export async function lookup({ symbol, chain }, request = fetch) {
  if (typeof symbol !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/.test(symbol) ||
      typeof chain !== 'string' || !/^evm:[1-9]\d{0,14}$/.test(chain)) {
    throw new Error('Use a token symbol and an EVM chain ID. Example: opencli bitpont tokens USDC --chain evm:5042')
  }

  const url = new URL('https://www.bitpont.com/api/v1/read/bridge.tokens')
  url.searchParams.set('chainId', chain)
  url.searchParams.set('q', symbol)
  const response = await request(url, {
    method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(20000)
  })
  if (response.status === 429) throw new Error('Bitpont rate limit reached. Respect Retry-After before requesting again.')
  if (!response.ok) throw new Error('Bitpont returned HTTP ' + response.status)
  const body = await response.json()
  if (body?.resource !== 'bridge.tokens' || !['available', 'partial'].includes(body.state) ||
      !Array.isArray(body.data?.tokens)) {
    throw new Error('Bitpont token catalog unavailable or unexpected')
  }
  const partial = body.state === 'partial' || body.data.isPartial !== false ||
    body.data.unavailableProviders?.length > 0 || body.pagination != null
  const coverage = partial ? 'partial' : 'available'
  const rows = new Map()
  const metadata = new Map()
  for (const token of body.data.tokens) {
    if (token?.chainId !== chain || typeof token.symbol !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/.test(token.symbol) || token.symbol.toLowerCase() !== symbol.toLowerCase()) continue
    const { address, decimals, isNative } = token
    if (typeof address !== 'string' || !/^0x[0-9a-f]{40}$/i.test(address) ||
        typeof isNative !== 'boolean' || !Number.isInteger(decimals) || decimals < 0 || decimals > 255 ||
        (!isNative && /^0x0{40}$/i.test(address))) {
      throw new Error('Invalid token metadata. Check the catalog before proceeding.')
    }
    const id = address.toLowerCase()
    if (metadata.has(id) && metadata.get(id) !== isNative) {
      throw new Error('Conflicting native asset flags. Check the catalog before proceeding.')
    }
    metadata.set(id, isNative)
    const key = isNative ? 'native' : id
    if (rows.has(key) && rows.get(key).decimals !== decimals) {
      throw new Error('Conflicting token precision. Check the catalog before proceeding.')
    }
    if (rows.has(key)) continue
    rows.set(key, {
      chain, symbol: token.symbol, kind: isNative ? 'native' : 'contract',
      contract: isNative ? null : address, decimals, coverage
    })
  }
  if (!rows.size) throw new Error('No exact matches in the ' + coverage + ' response.')
  return [...rows.values()]
}
