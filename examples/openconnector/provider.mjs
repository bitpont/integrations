import { defineProviderAction, defineProviderExecutors, ProviderRequestError, s } from '@oomol-lab/open-connector/provider'

const service = 'bitpont'
const chain = 'evm:42161'
const addressPattern = '^0x[0-9a-fA-F]{40}$'
const url = 'https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm:42161&q=USDC'
const decimals = s.integer('Decimal places in the import row.', { minimum: 0, maximum: 255 })
const action = defineProviderAction(service, {
  name: 'check_arbitrum_usdc',
  operationType: 'read',
  description: 'Compare an Arbitrum USDC import row by contract and precision. A match does not establish issuer authenticity.',
  inputSchema: s.requiredObject('Candidate USDC contract on Arbitrum One.', {
    chainId: s.literal(chain, { description: 'Arbitrum One.' }),
    contract: s.stringPattern(addressPattern, { description: 'Public token contract from your import row.' }),
    expectedDecimals: decimals
  }),
  outputSchema: s.requiredObject('Comparison of a single contract against the returned catalog.', {
    chainId: s.literal(chain),
    contract: s.stringPattern(addressPattern),
    expectedDecimals: decimals,
    catalogDecimals: s.nullableInteger('Decimal places for this address, or null if absent.'),
    result: s.stringEnum('Status for this import row.', ['match', 'precision_mismatch', 'not_returned']),
    partial: s.boolean('One or more sources or pages may be missing.'),
    servedAt: s.string('Time Bitpont served the response in UTC.'),
    review: s.url('Review other Arbitrum contracts on Bitpont.')
  })
})

const validDecimals = n => Number.isInteger(n) && n >= 0 && n <= 255

export async function checkImport(input, { fetcher, signal }) {
  const { chainId, contract, expectedDecimals } = input
  if (chainId !== chain || typeof contract !== 'string' || !new RegExp(addressPattern).test(contract) ||
      /^0x0{40}$/.test(contract) || !validDecimals(expectedDecimals)) {
    throw new ProviderRequestError(400, 'Expected an Arbitrum token contract and an integer precision from 0 to 255.')
  }

  // The lookup URL is constant. The candidate address and precision stay inside the host runtime.
  const timeout = AbortSignal.timeout(20000)
  const response = await fetcher(url, {
    method: 'GET', redirect: 'error', headers: { accept: 'application/json' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  })
  if (!response.ok) throw new ProviderRequestError(response.status, 'Bitpont token lookup failed.')
  const body = await response.json()
  const data = body?.data
  if (body?.resource !== 'bridge.tokens' || !['available', 'partial'].includes(body.state) ||
      !Number.isSafeInteger(body.servedAt) || body.servedAt <= 0 || body.servedAt > 8640000000000000 ||
      !Array.isArray(data?.tokens) || typeof data.isPartial !== 'boolean') {
    throw new ProviderRequestError(502, 'Invalid or unavailable Bitpont token catalog.')
  }

  const address = contract.toLowerCase()
  const rows = data.tokens.filter(row =>
    row?.chainId === chain && typeof row.address === 'string' && row.address.toLowerCase() === address)
  if (rows.length > 1 || rows.some(row =>
    row.symbol !== 'USDC' || row.isNative !== false || !validDecimals(row.decimals))) {
    throw new ProviderRequestError(502, 'Ambiguous or inconsistent USDC record. Review this contract manually.')
  }
  const catalogDecimals = rows[0]?.decimals ?? null
  return {
    chainId, contract: address, expectedDecimals, catalogDecimals,
    result: catalogDecimals === null ? 'not_returned' :
      catalogDecimals === expectedDecimals ? 'match' : 'precision_mismatch',
    partial: body.state === 'partial' || data.isPartial || Boolean(body.pagination?.nextCursor) ||
      Boolean(data.unavailableProviders?.length),
    servedAt: new Date(body.servedAt).toISOString(),
    review: 'https://www.bitpont.com/bridge/networks/arbitrum/'
  }
}

export const bitpont = {
  definition: {
    service, displayName: 'Bitpont', categories: ['Finance', 'Data'],
    homepageUrl: 'https://www.bitpont.com/',
    description: 'Check Arbitrum token metadata before importing a USDC contract.',
    authTypes: ['no_auth'], auth: [{ type: 'no_auth' }], actions: [action]
  },
  load: async () => ({
    executors: defineProviderExecutors({
      // OpenConnector fixed-host mode. Keep the entire HTTPS URL constant and reject redirects.
      skipDnsValidation: true,
      service, handlers: { [action.name]: checkImport },
      createContext: ({ signal }, fetcher) => ({ signal, fetcher })
    })
  })
}
