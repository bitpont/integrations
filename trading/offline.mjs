// Test preload only. Replace fetch before the real worker reads stdin.
import { readFileSync } from 'node:fs';
const fixtures = JSON.parse(readFileSync(new URL('../tests/fixtures.json', import.meta.url)));
globalThis.fetch = async (url, opts) => {
  const request = JSON.parse(opts.body);
  if (request.slippageBps === 99) return new Response(null,{status:429,headers:{'retry-after':'90'}});
  const market = request.inputMint ? 'swap-sol-usdc' :
    request.sourceChain ? 'bridge-base-usdc-ethereum-usdc' : 'swap-base-usdc-weth';
  const record = structuredClone(fixtures[market]);
  if (record.data.expiresAt) record.data.expiresAt += Date.now() - record.servedAt;
  record.servedAt = Date.now();
  return Response.json(record);
};
