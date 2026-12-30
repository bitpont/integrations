import test from 'node:test';
import assert from 'node:assert/strict';
import { marketId, resolveMarket, tokensFor } from '../core/catalogue.mjs';
import { fundingOptions, markets, reviewX402 } from '../examples/usdc-funding/funding.mjs';

const [base, solana, ethereum] = markets;
const aptos = markets.find(m => m.network === 'aptos');
const context = (changes = {}) => {
  const selectedRequirements = {
    network: base.network, asset: base.asset, scheme: 'exact', amount: '250000',
    payTo: 'example-merchant', maxTimeoutSeconds: 60, ...changes
  };
  return {
    paymentRequired: { x402Version: 2, accepts: [selectedRequirements] },
    selectedRequirements
  };
};
const funds = (units, market = base) => ({network: market.network, asset: market.asset, units});

test('all seven swaps and 42 bridges agree with exact reviewed catalogue assets', async () => {
  const urls = new Set();
  for (const to of markets) {
    const options = fundingOptions(to);
    assert.equal(options.length, to === aptos ? 1 : 7);
    assert.equal(options[0].kind, 'swap');
    for (const option of options) {
      const {kind, from} = option;
      const swap = from === to;
      assert.equal(kind, swap ? 'swap' : 'bridge');
      const source = await tokensFor(kind, from.name.toLowerCase());
      const target = await tokensFor(kind, to.name.toLowerCase());
      const input = swap ? source.find(t => from === solana
        ? t.address === 'So11111111111111111111111111111111111111112' : t.native)
        : source.find(t => t.address === from.asset);
      const output = target.find(t => t.address === to.asset);
      for (const [asset, market] of [[input, from], [output, to]]) {
        assert.ok(asset.reviewed && !asset.flagged);
        assert.equal(asset.chain, market === solana ? 'solana:mainnet'
          : market === aptos ? 'aptos:1' : market.network.replace('eip155:', 'evm:'));
      }
      assert.equal(input.symbol, swap ? from.native : 'USDC');
      assert.equal(output.symbol, 'USDC');
      assert.equal(output.decimals, 6);
      const pair = await resolveMarket(marketId(input, output));
      assert.equal(option.url, pair.url + (swap ? '#swap-workspace' : '#bridgeTicket'));
      urls.add(option.url);
    }
  }
  assert.equal(urls.size, 50);
  assert.equal(solana.network, 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp');
  assert.equal(aptos.network, 'aptos');
  assert.equal(aptos.asset, '0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b');
  assert.equal(fundingOptions(aptos)[0].url, 'https://www.bitpont.com/swap/aptos/apt/usdc/#swap-workspace');
});

test('native bridges require opt-in and match exact reviewed source and destination assets', async () => {
  const urls = new Set();
  for (const to of markets) {
    const defaults = fundingOptions(to);
    const options = fundingOptions(to, {nativeBridges: true});
    assert.deepEqual(options.slice(0, 7), defaults);
    assert.equal(options.length, to === aptos ? 1 : 13);
    assert.equal(defaults[0].inputSymbol, to.native);
    if (to === aptos) {
      assert.equal(options[0].url, 'https://www.bitpont.com/swap/aptos/apt/usdc/#swap-workspace');
      continue;
    }
    assert.ok(defaults.slice(1).every(o => o.inputSymbol === 'USDC'));
    for (const option of options.slice(7)) {
      const {from, inputSymbol, label, url} = option;
      assert.equal(option.kind, 'bridge');
      assert.notEqual(from, to);
      assert.equal(option.to, to);
      assert.equal(inputSymbol, from.native);
      assert.equal(label, 'Bridge ' + from.native + ' from ' + from.name + ' to USDC on ' + to.name);
      const inputs = await tokensFor('bridge', from.name.toLowerCase());
      const outputs = await tokensFor('bridge', to.name.toLowerCase());
      const input = inputs.find(t => t.native && t.symbol === inputSymbol);
      const output = outputs.find(t => t.address === to.asset);
      assert.ok(input.reviewed && !input.flagged && output.reviewed && !output.flagged);
      assert.equal(input.address, from === solana ? '1'.repeat(32) : '0x' + '0'.repeat(40));
      const pair = await resolveMarket(marketId(input, output));
      assert.equal(url, pair.url + '#bridgeTicket');
      urls.add(url);
    }
  }
  assert.equal(urls.size, 42);
});

test('native bridge options respect the selected offer and the balance gate', () => {
  const settings = {nativeBridges: true};
  const ctx = context({nativeBridges: true});
  assert.equal(reviewX402(ctx, funds('0')).options.length, 7);
  assert.equal(fundingOptions(base, {nativeBridges: 'true'}).length, 7);
  const result = reviewX402(ctx, funds('249999'), settings);
  assert.equal(result.missingUnits, '1');
  assert.deepEqual(result.options, fundingOptions(base, settings));
  assert.ok(result.options.some(o => o.url === 'https://www.bitpont.com/bridge/solana/sol/base/usdc/#bridgeTicket'));
  for (const balance of [undefined, funds('0', ethereum), funds('250000')]) {
    assert.deepEqual(reviewX402(ctx, balance, settings).options, []);
  }
  assert.deepEqual(fundingOptions({...base, asset: 'USDC'}, settings), []);
  const aptosCtx = context({network: aptos.network, asset: aptos.asset, amount: '1000000'});
  const aptosResult = reviewX402(aptosCtx, funds('0', aptos));
  assert.equal(aptosResult.options.length, 1);
  assert.equal(aptosResult.options[0].url, 'https://www.bitpont.com/swap/aptos/apt/usdc/#swap-workspace');
  assert.deepEqual(reviewX402(context({asset: ethereum.asset}), funds('0'), settings).options, []);
});

test('the client selection wins over the first offer and no merchant data reaches links', () => {
  const ctx = context({asset: '0x' + base.asset.slice(2).toUpperCase(), extra: {url: 'https://example.invalid/'}});
  ctx.paymentRequired.accepts.unshift(context(solana).selectedRequirements);
  const result = reviewX402(ctx, funds('100000'));
  assert.equal(result.state, 'shortfall');
  assert.equal(result.missingUnits, '150000');
  assert.deepEqual(result.options, fundingOptions(base));
  assert.doesNotMatch(JSON.stringify(result), /example-merchant|example\.invalid|250000|100000/);
  ctx.selectedRequirements = {...ctx.selectedRequirements};
  assert.equal(reviewX402(ctx, funds('0')).state, 'unsupported');
});

test('unsupported tokens, testnets and malformed offers never produce a link', () => {
  for (const token of [null, {}, {network: base.network, asset: 'USDC'},
    {...base, network: 'eip155:84532'}, {...base, asset: ethereum.asset},
    {...base, network: '../base'}, {...solana, asset: solana.asset.toLowerCase()},
    {...aptos, asset: '0xA'}]) {
    assert.deepEqual(fundingOptions(token), []);
  }
  const ctx = context();
  ctx.paymentRequired.x402Version = 1;
  for (const c of [null, ctx, context({scheme: 'upto'}), context({payTo: ''}),
    context({maxTimeoutSeconds: -1}), context({...solana, amount: String(2n ** 64n)}),
    ...[0, 1, '0', '-1', '+1', '1e6', '01', '0.5', '3 ', String(2n ** 256n)].map(amount => context({amount}))]) {
    assert.deepEqual(reviewX402(c, funds('0')), {state: 'unsupported', options: []});
  }
});

test('unknown, mismatched and sufficient balances never prompt a top-up', () => {
  for (const balance of [undefined, funds('0', ethereum), {...funds('0'), asset: 'USDC'},
    funds(-1), funds(0), funds(''), funds('0.01'), funds('0x0'), funds(String(2n ** 256n))]) {
    const result = reviewX402(context(), balance);
    assert.equal(result.state, 'balance-unknown');
    assert.deepEqual(result.options, []);
  }
  for (const units of ['250000', '250001']) {
    const result = reviewX402(context(), funds(units));
    assert.equal(result.state, 'covered');
    assert.deepEqual(result.options, []);
  }
});

test('a single atomic unit is preserved above the JavaScript safe integer range', () => {
  for (const market of markets) {
    const ctx = context({...market, amount: '9007199254740993'});
    const result = reviewX402(ctx, funds('9007199254740992', market));
    assert.equal(result.missingUnits, '1');
    assert.equal(result.options[0].to, market);
  }
});
