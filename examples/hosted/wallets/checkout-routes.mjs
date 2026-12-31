// Host must verify the exact mainnet token, decimals, order and available balance.
// The lookup returns only market links. It never includes an amount or recipient.
const markets = new Map([
  ['solana:USDC', [
    ['Swap USDT on Solana', '/swap/usdt/usdc/'],
    ['Bridge USDC from Polygon', '/bridge/polygon/usdc/solana/usdc/']
  ]],
  ['arbitrum:USDC', [
    ['Swap ETH on Arbitrum', '/swap/arbitrum/eth/usdc/'],
    ['Bridge USDC from Solana', '/bridge/solana/usdc/arbitrum/usdc/'],
    ['Bridge USDT from BNB Smart Chain', '/bridge/evm-56/usdt/arbitrum/usdc/']
  ]],
  ...['eth', 'usdc'].map(asset => [
    'ethereum:' + asset.toUpperCase(),
    [
      asset === 'eth' ? ['Swap USDC on Ethereum', '/swap/ethereum/usdc/eth/']
        : ['Swap ETH on Ethereum', '/swap/ethereum/eth/usdc/'],
      ...['Base', 'Solana', 'Arbitrum'].map(chain => [
        'Bridge USDC from ' + chain,
        '/bridge/' + chain.toLowerCase() + '/usdc/ethereum/' + asset + '/'
      ])
    ]
  ])
])

export function fundingChoices(order) {
  if (order?.verifiedMainnetAsset !== true || order.current !== true ||
      order.status !== 'open' || typeof order.missingUnits !== 'bigint' ||
      order.missingUnits <= 0n) return []
  return (markets.get(order.destination) ?? []).map(([label, path]) => ({
    label, href: 'https://www.bitpont.com' + path, rel: 'noopener noreferrer'
  }))
}
