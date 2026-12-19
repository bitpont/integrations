import { cli, Strategy } from '@jackwener/opencli/registry'
import { lookup } from './lookup.mjs'

cli({
  site: 'bitpont',
  name: 'tokens',
  access: 'read',
  description: 'List exact symbol matches on one EVM network from Bitpont’s bridge catalog.',
  domain: 'www.bitpont.com',
  strategy: Strategy.PUBLIC,
  browser: false,
  args: [
    { name: 'symbol', type: 'string', required: true, positional: true, help: 'Token symbol, e.g. USDC' },
    { name: 'chain', type: 'string', required: true, help: 'Bitpont EVM chain ID, e.g. evm:5042 for Arc' }
  ],
  columns: ['chain', 'symbol', 'kind', 'contract', 'decimals', 'coverage'],
  func: args => lookup(args)
})
