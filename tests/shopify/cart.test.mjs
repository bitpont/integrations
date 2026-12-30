import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Liquid } from 'liquidjs';
import { fundingOptions, markets } from '../../examples/usdc-funding/funding.mjs';

const source = readFileSync(new URL('../../examples/shopify/bitpont-usdc.liquid', import.meta.url), 'utf8');
const [markup, settings, end] = source.split(/{% (?:end)?schema %}/);
const engine = new Liquid({ strictFilters: true });
const template = engine.parse(markup);
const item = { quantity: 1, gift_card: false, selling_plan_allocation: null };
function render(overrides = {}, enabled = true, page = 'cart') {
  return engine.renderSync(template, {
    request: { page_type: page },
    section: { settings: { enable_help: enabled } },
    cart: {
      currency: { iso_code: 'USD' }, total_price: 2500, item_count: 1,
      items: [item], ...overrides
    }
  }).trim();
}

test('one cart section with a disabled checkbox and no configurable URLs', () => {
  assert.equal(end.trim(), '');
  const schema = JSON.parse(settings);
  assert.deepEqual(schema.enabled_on, { templates: ['cart'] });
  assert.equal(schema.limit, 1);
  assert.deepEqual(schema.presets, [{ name: schema.name }]);
  assert.equal(schema.settings.length, 1);
  const setting = schema.settings[0];
  assert.equal(setting.id, 'enable_help');
  assert.equal(setting.type, 'checkbox');
  assert.equal(setting.default, false);
  for (const value of [false, null, 'true', 'false']) assert.equal(render({}, value), '');
  assert.equal(render({}, true, 'product'), '');
});

for (const [label, cart] of Object.entries({
  empty: { item_count: 0, items: [] },
  unavailable: { items: [] },
  free: { total_price: 0 },
  'item with a checkout error': { items: [{ ...item, error_message: 'Out of stock' }] },
  'error mixed with another line': { item_count: 2, items: [item, { ...item, error_message: 'Unavailable' }] },
  'partial cart lines': { item_count: 2, items: [item] },
  'zero line quantity': { item_count: 1, items: [item, { ...item, quantity: 0 }] },
  'missing quantity': { items: [{ gift_card: false }] },
  'unknown gift card status': { items: [{ quantity: 1 }] },
  'null gift card status': { items: [{ ...item, gift_card: null }] },
  'unknown currency': { currency: {} },
  'non-USD presentment': { currency: { iso_code: 'EUR' } },
  'selling plan mixed with one-time items': {
    item_count: 2, items: [item, { ...item, selling_plan_allocation: { selling_plan: { id: 1 } } }]
  },
  'gift card': { items: [{ ...item, gift_card: true }] },
  'beyond the Liquid loop limit': { item_count: 51, items: Array(51).fill(item) }
})) {
  test('hide for ' + label, () => assert.equal(render(cart), ''));
}

test('inspect the last item at the loop limit', () => {
  const items = Array(50).fill(item);
  assert.match(render({ item_count: 50, items }), /<details>/);
  items[49] = { ...item, selling_plan_allocation: { id: 2 } };
  assert.equal(render({ item_count: 50, items }), '');
});

test('count units, including repeated variants, and allow empty error messages', () => {
  for (const error_message of [null, '', '  ']) {
    const cart = { item_count: 50, items: [item, { ...item, quantity: 49, error_message }] };
    assert.match(render(cart), /Need USDC on Base/);
  }
});

test('direct checkout first, then a wallet-specific check before separate payment', () => {
  const html = render();
  assert.ok(html.indexOf('pay directly') >= 0 && html.indexOf('pay directly') < html.indexOf('<a '));
  assert.match(html, /connected wallet/);
  assert.match(html, /receiving address/);
  assert.match(html, /preset amount/);
  assert.match(html, /minimum received/);
  assert.match(html, /Binance-Peg USDC/);
  assert.match(html, /USDC\.e/);
});

test('four static, opt-in markets with no cart fields or referrer', () => {
  const html = render();
  assert.match(html, /^<details>\s*<summary\b/);
  assert.match(html, /Bitpont may earn fees/);
  assert.match(html, /does not pay for this order/);
  assert.doesNotMatch(source, /{{|<(?:script|form|input|img|iframe)|\bon\w+\s*=/i);
  assert.equal(render({ note: 'private', token: 'secret', total_price: 98765,
    items: [{ ...item, properties: { note: 'private' } }] }), html);
  const links = [...html.matchAll(/<a href="([^"]+)"\s+target="_blank" rel="noopener noreferrer"[^>]*>/g)];
  assert.equal(html.match(/<a\b/g).length, 4);
  const options = fundingOptions(markets.find(m => m.network === 'eip155:8453'));
  assert.deepEqual(links.map(match => match[1]), [
    options.find(o => o.kind === 'swap').url,
    ...['Solana', 'Avalanche'].map(name =>
      options.find(o => o.from.name === name).url.replace('#bridgeTicket', '#sourceToken')),
    'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken'
  ]);
});
