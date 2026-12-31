import type { GenericQuoteRequest } from '@metamask/bridge-controller';
import { getBitpontQuoteUrl } from './bitpont-quote';

const form: GenericQuoteRequest = {
  walletAddress: '0x1111111111111111111111111111111111111111',
  srcChainId: 'eip155:1',
  destChainId: '0x2105',
  srcTokenAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  destTokenAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  srcTokenAmount: '1000000000',
  gasIncluded: false,
  gasIncluded7702: false,
};

describe('getBitpontQuoteUrl', () => {
  it.each([
    [1, form.srcTokenAddress, 'bridge/ethereum/usdc/base/usdc'],
    [
      '0xa4b1',
      '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
      'bridge/arbitrum/usdc/base/usdc',
    ],
    [
      '8453',
      '0x0000000000000000000000000000000000000000',
      'swap/base/eth/usdc',
    ],
  ] as const)(
    'opens only the fixed route for %s',
    (srcChainId, srcTokenAddress, path) => {
      const current = { ...form, srcChainId, srcTokenAddress };
      const completed = {
        ...current,
        destChainId: 8453,
        destWalletAddress: current.walletAddress,
        srcTokenAddress: srcTokenAddress.toLowerCase(),
      };
      expect(getBitpontQuoteUrl(current, completed)).toBe(
        `https://www.bitpont.com/${path}/`,
      );
    },
  );

  it.each([
    { srcChainId: 'eip155:11155111' },
    { srcChainId: 'solana:1' },
    { srcChainId: '1?ref=example' },
    { srcChainId: 42161 },
    { destChainId: 84532 },
    { srcTokenAddress: 'USDC' },
    { srcTokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb49' },
    { destTokenAddress: '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca' },
    { destWalletAddress: '0x2222222222222222222222222222222222222222' },
    { walletAddress: undefined },
    { srcTokenAmount: '0' },
    { srcTokenAmount: '-10' },
    { srcTokenAmount: '1.2' },
    { insufficientBal: true },
    { gasIncluded: true },
    { gasIncluded7702: true },
    { refuel: true },
    { isMoneyAccount: true },
    { aggIds: ['selected'] },
    { bridgeIds: ['selected'] },
  ])('declines unsupported or restricted input %j', (update) => {
    const changed = { ...form, ...update };
    expect(getBitpontQuoteUrl(changed, changed)).toBeUndefined();
    expect(getBitpontQuoteUrl(changed, form)).toBeUndefined();
    expect(getBitpontQuoteUrl(form, changed)).toBeUndefined();
  });

  it('hides the link until the completed request matches the form', () => {
    expect(getBitpontQuoteUrl(form)).toBeUndefined();
    for (const change of [
      { srcTokenAmount: '2000000000' },
      { slippage: 2 },
      { walletAddress: '0x2222222222222222222222222222222222222222' },
      {
        srcChainId: 42161,
        srcTokenAddress: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
      },
    ]) {
      expect(getBitpontQuoteUrl({ ...form, ...change }, form)).toBeUndefined();
    }
  });
});
