import test from 'node:test';
import assert from 'node:assert/strict';
import { marketId, resolveMarket, tokensFor } from '../core/catalogue.mjs';
import { markets, reviewGas } from '../examples/usdc-funding/funding.mjs';

const [base, solana, ethereum] = markets;
const native = market => market === solana ? '1'.repeat(32) : '0x' + '0'.repeat(40);
function snapshot(market, units = '0') {
  return {network: market.network, asset: native(market), units,
    accountId: 'private-payer', expiresAt: Date.now() + 60000};
}

test('42 incoming gas markets match reviewed native assets and canonical links', async () => {
  const links = new Set();
  for (const to of markets) {
    const result = reviewGas(snapshot(to, '2'), snapshot(to, '1'));
    assert.equal(result.state, 'shortfall');
    assert.equal(result.missingUnits, '1');
    assert.equal(result.options.length, markets.length - 1);
    assert.doesNotMatch(JSON.stringify(result), /private-payer/);
    for (const route of result.options) {
      assert.equal(route.kind, 'bridge');
      const from = markets.find(m => m.network === route.from.network);
      assert.notEqual(from, to);
      const [input, output] = await Promise.all([from, to].map(async (market, i) => {
        const tokens = await tokensFor('bridge', market.name.toLowerCase());
        const token = tokens.find(t => t.address === native(market));
        const side = i ? route.to : route.from;
        assert.ok(token.native && token.reviewed && !token.flagged);
        assert.equal(side.network, market.network);
        assert.equal(side.asset, token.address);
        assert.equal(side.symbol, token.symbol);
        assert.equal(side.decimals, token.decimals);
        return token;
      }));
      const pair = await resolveMarket(marketId(input, output));
      assert.equal(route.url, pair.url + '#bridgeTicket');
      assert.ok(route.label.includes(output.symbol + ' on ' + to.name));
      links.add(route.url);
    }
  }
  assert.equal(links.size, 42);
});

test('gas funding needs the exact native asset, network and current payer', () => {
  const reserve = snapshot(base, '100');
  for (const balance of [undefined, null, snapshot(ethereum), snapshot(solana),
    {...snapshot(base), asset: base.asset}, {...snapshot(base), asset:'ETH'},
    {...snapshot(base), asset:'0x4200000000000000000000000000000000000006'},
    {...snapshot(base), accountId:'new-payer'}, {...snapshot(base), units:0}]) {
    assert.deepEqual(reviewGas(reserve, balance), {state:'balance-unknown', options:[]});
  }
  for (const patch of [{network:'eip155:84532'}, {accountId:' '}, {accountId:undefined},
    {asset:base.asset}, {asset:'ETH'}, {asset:'../eth'}, {units:'0'}, {units:'-1'},
    {units:'0.3'}, {units:'01'}, {units:String(2n ** 256n)}]) {
    assert.deepEqual(reviewGas({...reserve, ...patch}, snapshot(base)), {state:'unsupported', options:[]});
  }
  assert.equal(reviewGas(snapshot(solana, String(2n ** 64n)), snapshot(solana)).state, 'unsupported');
});

test('an expired or undated estimate or balance cannot suggest a bridge', () => {
  const reserve = snapshot(base, '10');
  const balance = snapshot(base);
  for (const expiresAt of [undefined, null, Infinity, NaN, 0, '9999999999999', Date.now()]) {
    assert.deepEqual(reviewGas({...reserve, expiresAt}, balance), {state:'unsupported', options:[]});
    assert.deepEqual(reviewGas(reserve, {...balance, expiresAt}), {state:'balance-unknown', options:[]});
  }
  balance.expiresAt -= 5000;
  assert.equal(reviewGas(reserve, balance).expiresAt, balance.expiresAt);
  reserve.expiresAt -= 10000;
  assert.equal(reviewGas(reserve, balance).expiresAt, reserve.expiresAt);
});

test('a fresh gas balance closes the gap without rounding, payment or retry', () => {
  const reserve = snapshot(base, '9007199254740993');
  const low = snapshot(base, '9007199254740992');
  const result = reviewGas(reserve, low);
  assert.equal(result.missingUnits, '1');
  for (const units of [reserve.units, '9007199254740994']) {
    assert.deepEqual(reviewGas(reserve, snapshot(base, units)), {state:'covered', options:[]});
  }
});

test('gas estimates and balances must agree on native precision and EVM chain ID when supplied', () => {
  for (const market of markets) {
    const decimals = market === solana ? 9 : 18;
    const metadata = {decimals};
    if (market !== solana) metadata.chainId = Number(market.network.split(':')[1]);
    const reserve = {...snapshot(market, '10'), ...metadata};
    for (const amount of ['0', '10']) {
      const balance = {...snapshot(market, amount), ...metadata};
      const good = reviewGas(reserve, balance);
      assert.equal(good.state, amount === '0' ? 'shortfall' : 'covered');
      assert.equal(good.options.length, amount === '0' ? 6 : 0);
      for (const bad of [{decimals: 6}, {decimals: String(decimals)}, {decimals: null},
        {chainId: market === ethereum ? 8453 : 1}, {chainId: String(metadata.chainId)}, {chainId: null}]) {
        assert.deepEqual(reviewGas({...reserve, ...bad}, balance), {state: 'unsupported', options: []});
        assert.deepEqual(reviewGas(reserve, {...balance, ...bad}), {state: 'balance-unknown', options: []});
      }
    }
  }
});
