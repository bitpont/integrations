import type { GenericQuoteRequest } from '@metamask/bridge-controller';

type Request = Partial<GenericQuoteRequest>;

const baseUsdc = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

// Explicit mainnet pairs only. Never resolve a token by its display symbol
// or interpolate user input into the URL.
const routes = [
  {
    chain: 8453,
    token: '0x0000000000000000000000000000000000000000',
    url: 'https://www.bitpont.com/swap/base/eth/usdc/',
  },
  {
    chain: 1,
    token: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    url: 'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/',
  },
  {
    chain: 42161,
    token: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
    url: 'https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/',
  },
];

function matchesChain(value: Request['srcChainId'], id: number) {
  return (
    value === id ||
    value === String(id) ||
    value === `eip155:${id}` ||
    value === `0x${id.toString(16)}`
  );
}

function matchRoute(request: Request) {
  const account = request.walletAddress?.toLowerCase();
  if (
    !account ||
    !/^0x[0-9a-f]{40}$/u.test(account) ||
    (request.destWalletAddress !== undefined &&
      request.destWalletAddress.toLowerCase() !== account) ||
    !/^[1-9][0-9]*$/u.test(request.srcTokenAmount ?? '') ||
    request.insufficientBal ||
    request.gasIncluded ||
    request.gasIncluded7702 ||
    request.refuel ||
    request.isMoneyAccount ||
    request.aggIds?.length ||
    request.bridgeIds?.length ||
    !matchesChain(request.destChainId, 8453) ||
    request.destTokenAddress?.toLowerCase() !== baseUsdc
  ) {
    return undefined;
  }

  return routes.find(
    ({ chain, token }) =>
      matchesChain(request.srcChainId, chain) &&
      request.srcTokenAddress?.toLowerCase() === token,
  );
}

// Require the current form to match the controller's completed request.
// This is a separate quote. No recipient, amount or transaction is forwarded.
export function getBitpontQuoteUrl(
  form: Request,
  completed?: Request,
): string | undefined {
  if (
    !completed ||
    form.walletAddress?.toLowerCase() !==
      completed.walletAddress?.toLowerCase() ||
    form.srcTokenAmount !== completed.srcTokenAmount ||
    form.slippage !== completed.slippage
  ) {
    return undefined;
  }
  const route = matchRoute(form);
  return route && route === matchRoute(completed) ? route.url : undefined;
}
