import { routes } from '../core/routes.mjs';
import { requestQuote } from '../core/quote.mjs';
import { describeQuote } from '../core/display.mjs';
import { quoteMarket, needsWallet } from '../core/market-quote.mjs';

async function run(task) {
  if (!task || typeof task !== 'object' || Array.isArray(task)) throw Error();
  if (Object.hasOwn(task,'query')) {
    const {kind,network,query,offset,limit}=task;
    if (Object.keys(task).length !== 5 || !['swap','bridge'].includes(kind) ||
        typeof network !== 'string' || !/^[a-z0-9-]{1,48}$/.test(network) ||
        typeof query !== 'string' || !/^[a-zA-Z0-9_$+.:-]{1,300}$/.test(query) ||
        !Number.isInteger(offset) || offset<0 || offset>999999 ||
        !Number.isInteger(limit) || limit<1 || limit>30) throw Error();
    const {searchTokens} = await import('../core/catalogue.mjs');
    const {items,total} = await searchTokens(kind,network,query,offset,limit);
    return {total,items:items.map(({symbol,address,decimals,reviewed,flagged}) => ({symbol,address,decimals,reviewed,flagged}))};
  }
  const fields = ['market','amount','slippage_bps','public_address'];
  if (Object.keys(task).some(key => !fields.includes(key))) throw Error();
  const legacy = routes.find(r => r.id === task.market);
  if (!legacy && (typeof task.market !== 'string' || !/^[sb]~[a-zA-Z0-9_~:-]{1,798}$/.test(task.market))) throw Error();
  const route = legacy ?? await (await import('../core/catalogue.mjs')).resolveMarket(task.market);
  if (route.id !== task.market || needsWallet(route) || (task.public_address != null &&
      (route.kind !== 'swap' || !route.from.chain.startsWith('evm:')))) throw Error();
  const args = [task.amount,task.slippage_bps,task.public_address];
  const view = legacy ? describeQuote(route,await requestQuote(route.id,...args)) : await quoteMarket(route,...args);
  const {quantity,expiresAt,rows}=view;
  const flagged = !!(route.from.flagged || route.to.flagged);
  const notes = flagged ? ['Flagged token. Verify both assets before continuing.', ...view.notes] : view.notes;
  return {market:route.id,source:route.from.symbol,destination:route.to.symbol,
    review_url:route.url,slippage_bps:task.slippage_bps,quantity,expiresAt,rows,notes,flagged};
}

try {
  let input = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    if (input.length + chunk.length > 1400) throw Error();
    input += chunk;
  }
  process.stdout.write(JSON.stringify(await run(JSON.parse(input))));
} catch (error) {
  const wait = String(error?.retryAfter ?? '');
  let seconds = /^\d{1,9}$/.test(wait) ? Number(wait) : Math.ceil((Date.parse(wait)-Date.now())/1000);
  if (!(seconds > 0)) seconds = error?.status === 429 ? 60 : null;
  process.stdout.write(JSON.stringify({ retry_after:seconds }));
  process.exitCode = 1;
}
