// Native Response is supported by Next.js App Router route handlers.
import { reviewPath, sources } from '../../../lib/solFunding';

const sol = '11111111111111111111111111111111';
const amount = '25000000';
const positive = (v: unknown): v is string => typeof v === 'string' && /^[1-9]\d{0,19}$/.test(v);

function decimal(units: string, places: number) {
  const padded = units.padStart(places + 1, '0');
  return `${padded.slice(0, -places)}.${padded.slice(-places)}`
    .replace(/0+$/, '')
    .replace(/\.$/, '');
}

function unavailable() {
  return Response.json(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

// Five fixed USDC markets, one illustrative amount. No user-supplied payload is forwarded.
export async function GET(request: Request) {
  const network = new URL(request.url).searchParams.get('from');
  const source = sources.find((item) => item.network === network);
  if (!source) return Response.json(null, { status: 400 });
  const chain = `evm:${source.id}`;
  try {
    const response = await fetch('https://www.bitpont.com/api/v1/agent/bridge/quote', {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      // Even brief stale-while-revalidate caching can serve an expired quote after an idle period.
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        sourceChain: chain,
        destinationChain: 'solana:mainnet',
        from: source.usdc,
        to: sol,
        amount,
        slippageBps: 50,
      }),
    });
    if (!response.ok) return unavailable();

    const { state, data: q } = await response.json();
    const fee = q?.fee;
    const extra = q?.additionalSourceFee;
    if (!q) return unavailable();
    const ttl = q.expiresAt - Date.now();
    if (
      state !== 'available' ||
      q.provider !== 'debridge' ||
      q.warning !== null ||
      q.executable !== false ||
      q.submitted !== false ||
      q.reviewUrl !== reviewPath(source) ||
      q.amount !== amount ||
      q.source?.chainId !== chain ||
      q.source.address !== source.usdc ||
      q.source.decimals !== 6 ||
      q.destination?.chainId !== 'solana:mainnet' ||
      q.destination.address !== sol ||
      q.destination.decimals !== 9 ||
      q.destination.isNative !== true ||
      !positive(q.minOut) ||
      !positive(q.outAmount) ||
      BigInt(q.minOut) > BigInt(q.outAmount) ||
      !Number.isSafeInteger(q.expiresAt) ||
      ttl < 3000 ||
      ttl > 60000 ||
      fee?.state !== 'quoted' ||
      fee.chainId !== chain ||
      fee.bps !== 40 ||
      fee.expectedBaseUnits !== '100000' ||
      fee.sourceAsset !== source.usdc ||
      fee.basis !== 'source-input' ||
      extra?.symbol !== (network === 'polygon' ? 'POL' : 'ETH') ||
      extra.decimals !== 18 ||
      !positive(extra.amount)
    ) {
      return unavailable();
    }

    return Response.json(
      {
        minimum: decimal(q.minOut, 9),
        extra: `${decimal(extra.amount, 18)} ${extra.symbol}`,
        expiresAt: q.expiresAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return unavailable();
  }
}
