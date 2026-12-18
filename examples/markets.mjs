// Resolve the same assets the widget selects. This example makes no network requests.
import { networks, resolveMarket } from '../core/catalogue.mjs';

const usdc = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const weth = '0x4200000000000000000000000000000000000006';
const ethereumUsdc = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
for (const id of ['s~base~'+usdc+'~'+weth, 'b~base~'+usdc+'~ethereum~'+ethereumUsdc]) {
  const market = await resolveMarket(id);
  console.log(market.label);
  console.log(market.url);
  console.log('Market ID', market.id);
  console.log('Networks in this catalogue', networks[market.kind].length);
}
