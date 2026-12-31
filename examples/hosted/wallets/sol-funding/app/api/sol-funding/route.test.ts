/** @jest-environment node */
import { sources, reviewPath } from '../../../lib/solFunding';
import { GET } from './route';

const fetchQuote = jest.fn();
const originalFetch = global.fetch;
const sol = '11111111111111111111111111111111';

function sample(index = 0, changes = {}) {
  const source = sources[index];
  const polygon = source.network === 'polygon';
  const data = {
    provider: 'debridge',
    warning: null,
    submitted: false,
    executable: false,
    source: { chainId: `evm:${source.id}`, address: source.usdc, decimals: 6 },
    destination: { chainId: 'solana:mainnet', address: sol, isNative: true, decimals: 9 },
    reviewUrl: reviewPath(source),
    amount: '25000000',
    outAmount: '405000001',
    minOut: '405000000',
    expiresAt: Date.now() + 25000,
    fee: {
      state: 'quoted',
      chainId: `evm:${source.id}`,
      bps: 40,
      sourceAsset: source.usdc,
      basis: 'source-input',
      expectedBaseUnits: '100000',
    },
    additionalSourceFee: {
      amount: polygon ? '500000000000000000' : '1000000000000000',
      decimals: 18,
      symbol: polygon ? 'POL' : 'ETH',
    },
    ...changes,
  };
  fetchQuote.mockResolvedValue({ ok: true, json: async () => ({ state: 'available', data }) });
  return data;
}

const request = (from: string) =>
  GET(
    new Request(`https://localhost/api/sol-funding?from=${from}&amount=1`, {
      headers: { cookie: 'private' },
    })
  );

beforeEach(() => {
  global.fetch = fetchQuote;
  fetchQuote.mockReset();
});
afterAll(() => {
  global.fetch = originalFetch;
});

it.each(sources.map((source, index) => ({ ...source, index })))(
  'quotes only the fixed USDC to SOL pair on $network',
  async ({ network, id, usdc, index }) => {
    const { expiresAt } = sample(index);
    const response = await request(network);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      minimum: '0.405',
      extra: network === 'polygon' ? '0.5 POL' : '0.001 ETH',
      expiresAt,
    });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const [url, init] = fetchQuote.mock.calls[0];
    expect(url).toBe('https://www.bitpont.com/api/v1/agent/bridge/quote');
    expect(init.cache).toBe('no-store');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({
      sourceChain: `evm:${id}`,
      destinationChain: 'solana:mainnet',
      from: usdc,
      to: sol,
      amount: '25000000',
      slippageBps: 50,
    });
  }
);
it('rejects unknown markets before contacting the provider', async () => {
  expect((await request('devnet')).status).toBe(400);
  expect(fetchQuote).not.toHaveBeenCalled();
});
it.each([
  { provider: 'other' },
  { warning: 'high loss' },
  { submitted: true },
  { executable: true },
  { minOut: '1000000001' },
  { minOut: '0' },
  { expiresAt: 0 },
  { amount: '5' },
  { source: {} },
  { destination: {} },
  { fee: {} },
  { additionalSourceFee: null },
  { reviewUrl: 'https://example.org/' },
])('drops unusable quotes %p', async (changes) => {
  sample(0, changes);
  expect((await request('base')).status).toBe(503);
});
it('rejects a fee reported on a different network', async () => {
  const data = sample();
  data.fee.chainId = 'evm:1';
  expect((await request('base')).status).toBe(503);
});
it('does not forward an upstream error', async () => {
  fetchQuote.mockRejectedValue(new Error('timeout'));
  expect((await request('base')).status).toBe(503);
});
