// A local terminal walkthrough. Balances, IDs and expiration intervals are fixed samples.
import { destination, sources, reviewBtcpayCheckout } from './funding.mjs';

const balances = new Map([['0', '0'], ['18', '18000000'], ['25', '25000000']]);
const modes = ['fresh', 'expired', 'stale-base', 'stale-source', 'no-gas'];
const usage = [
  'Offline BTCPay example for a 25 USDC invoice on Base',
  'node examples/btcpay/try-btcpay.mjs [balance] [source] [scenario]',
  'Balances    0, 18, 25',
  'Sources     none, ' + sources.map(s => s.id).join(', '),
  'Scenarios   ' + modes.join(', '),
  'Try         node examples/btcpay/try-btcpay.mjs 18 solana-usdc',
  'Use only these sample choices. No wallet, account or invoice input is needed.'
].join('\n');

function run(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(usage);
  const [balance = '18', id = 'none', mode = 'fresh'] = args;
  const source = sources.find(item => item.id === id);
  if (args.length > 3 || !balances.has(balance) || !modes.includes(mode) ||
      (!source && id !== '' && id !== 'none')) {
    process.exitCode = 2;
    return console.error(usage);
  }

  // The host creates the simulated balances. The server wrapper supplies its own time.
  const now = Date.now();
  const accountId = 'synthetic-shopper';
  const invoice = {status:'open', amount:'25.00', currency:'USDC', accountId,
    network:'base', asset:destination.asset, expiresAt:mode === 'expired' ? now : now + 30000};
  const snapshot = {destination:{accountId, network:'base', asset:destination.asset,
    units:balances.get(balance), expiresAt:mode === 'stale-base' ? now : now + 10000}};
  if (source) {
    snapshot.source = {accountId, network:source.network, asset:source.asset,
      ...(source.network === 'evm-56' ? {chainId:56, decimals:18} : {}),
      units:source.network === 'evm-56' ? '8000000000000000000' :
        source.symbol === 'ETH' ? '30000000000000000' :
        source.network === 'avalanche' && balance === '18' ? '8000000' : '50000000',
      gasReady:mode !== 'no-gas', expiresAt:mode === 'stale-source' ? now : now + 5000};
  }
  const {result} = reviewBtcpayCheckout(invoice, snapshot, source?.id);
  const print = (title, value) => console.log(title.padEnd(15) + value);
  console.log('BTCPay  /  Offline sample');
  print('Invoice', '25 USDC on Base');
  print('Base sample', balance + ' USDC');
  print('Source', source?.id ?? 'none');
  print('Scenario', mode);
  print('Result', result.state);
  if (result.missingUnits !== undefined) {
    print('Shortfall', BigInt(result.missingUnits) / 1000000n + ' USDC');
  }
  if (result.validUntil !== undefined) {
    print('Review window', (result.validUntil - now) / 1000 + ' simulated seconds');
  }
  console.log();
  if (result.url) {
    console.log(result.label);
    if (source.network === 'evm-56') console.log('The sample holds 8 Binance-Peg USDC on BNB Smart Chain (chain 56, 18 decimals). Keep BNB for approvals and gas. Verify a fresh quote covers the full Base shortfall after costs.');
    if (source.network === 'avalanche') console.log('Use native USDC on Avalanche C-Chain. Exclude USDC.e and reserve AVAX for gas and extra costs.');
    console.log(result.url);
    console.log(source.symbol === 'ETH'
      ? 'The swap uses the connected wallet. Check that it is the intended wallet.'
      : 'Verify the receiving address against the shopper’s own wallet on Base.');
    console.log('Replace any preset amount. The market does not receive the invoice amount or gap.');
    console.log('Bitpont can earn fees. A positive balance does not prove the route is affordable.');
    console.log('Check a fresh quote, expiry, approvals, gas and provider costs.');
    console.log('The minimum received after costs must cover the shortfall.');
  } else if (result.state === 'shortfall') {
    console.log('Optional choices');
    for (const option of result.options) print(option.id, option.label);
    console.log('Try  node examples/btcpay/try-btcpay.mjs ' + balance + ' solana-usdc');
  } else {
    console.log({
      covered:'The sample balance covers the invoice. No funding link is needed.',
      unsupported:'The sample invoice has expired. Get a current invoice before continuing.',
      'balance-unknown':'The Base balance is stale. Never replace an unknown balance with zero.',
      'check-source':'Recheck the source balance and gas readiness before showing a market.'
    }[result.state]);
  }
  console.log('No live quote or payment. Confirm receipt, then pay the current invoice separately.');
}

run(process.argv.slice(2));
