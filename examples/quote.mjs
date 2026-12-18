// Request one read-only quote. No wallet address, API key or signing permission.
import { resolveMarket } from '../core/catalogue.mjs';
import { quoteMarket, needsWallet } from '../core/market-quote.mjs';

const fallback = 's~base~0x833589fcd6edb6e08f4c7c32d4f71b54bda02913~0x4200000000000000000000000000000000000006';
const [id = fallback, amount = '100'] = process.argv.slice(2);
try {
  const pair = await resolveMarket(id);
  console.log('Review market', pair.url);
  if (needsWallet(pair) || pair.from.flagged || pair.to.flagged) {
    throw Error('Review this pair directly on Bitpont.');
  }
  if (!pair.from.reviewed || !pair.to.reviewed) {
    console.warn('Check the exact identifiers of unverified tokens before proceeding.');
  }
  const estimate = await quoteMarket(pair, amount, 50);
  console.log('Quote expires', new Date(estimate.expiresAt).toISOString());
  console.table(estimate.rows.map(({output, minimum, symbol, rate, fee}) =>
    ({output, minimum, symbol, bitpontRate: rate, bitpontFee: fee})));
  for (const note of estimate.notes) console.log(note);
  console.log('No transaction has been submitted. Recheck the amount and fees on Bitpont.');
} catch (error) {
  console.error(error.message);
  if (error.retryAfter) console.error('Retry-After', error.retryAfter);
  process.exitCode = 1;
}
