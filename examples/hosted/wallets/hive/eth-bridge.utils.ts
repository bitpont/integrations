// Map a trusted built-in wallet network to these fields. Unknown networks fail closed.
type EvmChain = {
  type: string; chainId: string; mainToken: string; active: boolean
  isCustom: boolean; isDefaultOverride: boolean; testnet: boolean
};

const destinations = [
  { chainId: '0x1', slug: 'ethereum' },
  { chainId: '0x2105', slug: 'base' },
  { chainId: '0xa4b1', slug: 'arbitrum' },
  { chainId: '0xa', slug: 'optimism' },
] as const;

type Destination = (typeof destinations)[number];

// Example fee assumption for a local preview. Always replace with the fee in a current quote.
// https://www.bitpont.com/api/v1/agent/bridge/fees
const feeBps = 40;
const origin = 'https://www.bitpont.com';

const getDestination = (chain: EvmChain) => {
  if (
    chain.type !== 'EVM' ||
    chain.active !== true ||
    chain.isCustom !== false ||
    chain.isDefaultOverride !== false ||
    chain.testnet !== false ||
    chain.mainToken !== 'ETH'
  ) {
    return;
  }
  return destinations.find((item) => item.chainId === chain.chainId);
};

// Solana USDC uses six decimal places and an unsigned 64-bit amount.
// Keep the estimate local. No request is sent from the extension.
const estimateFee = (value: string) => {
  if (!/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(value)) return;
  const [integer, decimals = ''] = value.split('.');
  const units = BigInt(integer + decimals.padEnd(6, '0'));
  if (units <= BigInt(0) || units > BigInt('18446744073709551615')) return;

  const fee = (units * BigInt(feeBps)) / BigInt(10000);
  if (!fee) return '<0.000001';
  const whole = String(fee / 1000000n);
  const fraction = String(fee % 1000000n).padStart(6, '0').replace(/0+$/, '');
  return whole + '.' + fraction.padEnd(2, '0');
};

const marketUrl = (target: Destination) => {
  const match = destinations.find(d => d.chainId === target.chainId && d.slug === target.slug);
  return match ? origin + '/bridge/solana/usdc/' + match.slug + '/eth/' : undefined;
};

export const EthBridgeUtils = { getDestination, estimateFee, marketUrl };
