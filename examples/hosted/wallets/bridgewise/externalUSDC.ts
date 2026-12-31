export type Pair = Readonly<{
  sourceChain: string; destinationChain: string;
  sourceToken: string; destinationToken: string;
}>;

export function externalUSDC(params: Pair, request: {
  state: 'idle' | 'pending' | 'success' | 'error';
  id: number; currentId: number; quotes: readonly unknown[];
  nativeUsdcVerified: boolean;
}) {
  if (request.state !== 'success' || !Number.isSafeInteger(request.id) ||
      request.id !== request.currentId || !Array.isArray(request.quotes) ||
      request.quotes.length !== 0 || request.nativeUsdcVerified !== true ||
      !['Base','8453'].includes(params.sourceChain) ||
      !['Arbitrum','42161'].includes(params.destinationChain) ||
      params.sourceToken !== 'USDC' || params.destinationToken !== 'USDC') return null;
  return {
    href: 'https://www.bitpont.com/bridge/base/usdc/arbitrum/usdc/',
    target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer',
    children: 'Review on Bitpont (external). Fees and gas confirmed separately on Bitpont.'
  } as const;
}
