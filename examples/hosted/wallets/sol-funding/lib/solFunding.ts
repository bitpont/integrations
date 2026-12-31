// The wallet address and mint details are never part of a preview.
export const sources = [
  { network: 'base', label: 'Base', id: 8453, usdc: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' },
  {
    network: 'arbitrum',
    label: 'Arbitrum',
    id: 42161,
    usdc: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
  },
  {
    network: 'optimism',
    label: 'Optimism',
    id: 10,
    usdc: '0x0b2c639c533813f4aa9d7837caf62653d097ff85',
  },
  {
    network: 'polygon',
    label: 'Polygon',
    id: 137,
    usdc: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359',
  },
  {
    network: 'ethereum',
    label: 'Ethereum',
    id: 1,
    usdc: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  },
] as const;

export const reviewPath = (source: (typeof sources)[number]) =>
  `/bridge/${source.network}/usdc/solana/sol/`;

export type SolPreview = { minimum: string; extra: string; expiresAt: number };
