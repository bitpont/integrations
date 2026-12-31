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

test('Dawn staging wraps the same Liquid in an inert template and refuses to overwrite', async t => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { fileURLToPath } = await import('node:url');
  const { spawnSync } = await import('node:child_process');
  const cwd = mkdtempSync(join(tmpdir(), 'bitpont-cart-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = name => new URL('../../examples/shopify/' + name, import.meta.url);
  const stage = () => spawnSync(process.execPath, [fileURLToPath(file('prepare-dawn.mjs'))], { cwd });
  const result = stage();
  assert.equal(result.status, 0, result.stderr.toString());
  const output = name => readFileSync(join(cwd, 'bitpont-dawn', name), 'utf8');
  const section = output('sections/bitpont-usdc.liquid');
  assert.equal(output('assets/bitpont-dawn.js'), readFileSync(file('bitpont-dawn.js'), 'utf8'));
  assert.notEqual(stage().status, 0);
  assert.equal(output('sections/bitpont-usdc.liquid'), section);
  const [body, schema] = section.split('{% schema %}');
  assert.equal(schema, source.split('{% schema %}')[1]);
  const dawn = new Liquid({ strictFilters: true });
  dawn.registerFilter('asset_url', name => '/assets/' + name);
  const view = (overrides = {}, enabled = true, mode = 'page', page = 'cart') => dawn.parseAndRenderSync(body, {
    request: { page_type: page }, settings: { cart_type: mode },
    section: { settings: { enable_help: enabled } },
    cart: { currency: { iso_code: 'USD' }, total_price: 2500, item_count: 1, items: [item], ...overrides }
  }).trim();
  const valid = view();
  assert.match(valid, /<script src="\/assets\/bitpont-dawn.js" defer="defer"><\/script>/);
  assert.doesNotMatch(valid, /<template data-bitpont-dawn(?:-v2)?>/);
  assert.equal(valid.match(/<template data-bitpont-dawn-v3>([\s\S]*?)<\/template>/)[1].trim(), render());
  assert.doesNotMatch(valid.replace(/<template[\s\S]*?<\/template>/, ''), /href=|<form/);
  assert.match(valid, /<div data-bitpont-help><\/div>/);
  for (const mode of ['drawer', 'unknown', '', null]) assert.equal(view({}, true, mode), '');
  for (const mode of ['page', 'notification']) {
    assert.equal(view({}, true, mode), valid);
    assert.equal(view({}, false, mode), '');
    assert.equal(view({}, true, mode, 'product'), '');
    for (const cart of [{ item_count: 0 }, { currency: { iso_code: 'EUR' } },
      { items: [{ ...item, error_message: 'Unavailable' }] }, { items: [{ ...item, gift_card: true }] }]) {
      assert.equal(view(cart, true, mode), '');
    }
  }
});

async function pageCart({ blocked = false, legacy = false } = {}) {
  const { runInNewContext } = await import('node:vm');
  const asset = readFileSync(new URL('../../examples/shopify/bitpont-dawn.js', import.meta.url), 'utf8');
  const callbacks = {};
  const requests = [];
  const input = { validity: { valid: true }, value: '1', defaultValue: '1' };
  const error = { textContent: '' };
  const shell = { classList: { contains: () => false }, querySelectorAll: () => [input] };
  const copies = [];
  function anchor(href, attributes = {}) {
    const listeners = {};
    return {
      href,
      setAttribute(name, value) { attributes[name] = value; },
      removeAttribute(name) { if (name === 'href') delete this.href; else delete attributes[name]; },
      closest(selector) {
        return selector === 'a[data-bitpont-dawn-market]' && 'data-bitpont-dawn-market' in attributes ? this : null;
      },
      cloneNode() { return anchor(this.href, { ...attributes }); },
      addEventListener(type, fn) { listeners[type] = fn; },
      fire(type, preventDefault) {
        const event = { type, target: { closest: selector => this.closest(selector) }, preventDefault };
        if (this === host.market || copies.includes(this)) callbacks[type]?.(event);
        listeners[type]?.(event);
      }
    };
  }
  const host = {
    isConnected: true, hasChildNodes: () => false,
    contains(link) { return this.market === link; },
    querySelectorAll: () => host.market ? [host.market] : [],
    replaceChildren(node) {
      this.action = node;
      this.market = node && anchor('https://www.bitpont.com/bridge/solana/usdc/base/usdc/#sourceToken');
    },
  };
  const wrapper = { id: 'shopify-section-template--123__help', querySelector: () => host };
  const original = {
    isConnected: true, closest: () => wrapper, innerHTML: render(),
    content: { cloneNode: () => 'local links' }
  };
  const events = {
    addEventListener(type, fn) {
      const prior = callbacks[type];
      callbacks[type] = event => { prior?.(event); fn(event); };
    }
  };
  const saves = new Set();
  runInNewContext(asset, {
    Set, URL, AbortController, setTimeout, clearTimeout, window: events,
    location: { href: 'https://store.example/fr/cart?note=private#cart' },
    customElements: { get: () => ({ pendingQuantitySaves: saves }) },
    PUB_SUB_EVENTS: { cartUpdate: 'cart-update' },
    subscribe(type, fn) { callbacks[type] = fn; },
    document: {
      ...events,
      getElementById: () => shell,
      querySelector: selector => selector.includes('cart-drawer') && !blocked ? null : shell,
      querySelectorAll: selector => {
        if (selector.startsWith('a[')) return copies.filter(link => link.closest(selector));
        if (!selector.startsWith('template')) return [error];
        const marker = legacy ? 'data-bitpont-dawn-v2' : 'data-bitpont-dawn-v3';
        return selector === 'template[' + marker + ']' ? [original] : [];
      },
      createElement: () => ({
        set innerHTML(html) {
          this.content = { childElementCount: 1, firstElementChild: {
            id: wrapper.id, querySelector: () => ({ innerHTML: html })
          } };
        }
      })
    },
    fetch(url, options) {
      // Ignore abort to verify that an old response still cannot restore actions.
      return new Promise(resolve => requests.push({ url, options,
        finish: (html = original.innerHTML) => resolve({ ok: true, text: async () => html })
      }));
    }
  });
  const edit = () => callbacks.input({ target: { closest: () => true } });
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const saved = async () => {
    saves.add('pending');
    callbacks['cart-update']({ source: 'cart-items', cartData: { item_count: 1 } });
    saves.clear();
    await tick();
  };
  return { host, input, saves, error, callbacks, requests, edit, saved, tick, copies };
}

test('Dawn restores only the last matching local section after a successful save', async () => {
  const { host, error, requests, edit, saved, tick } = await pageCart();
  assert.equal(host.action, 'local links');
  assert.equal(requests.length, 0);
  edit();
  assert.equal(host.action, undefined);
  await saved();
  assert.equal(requests[0].url.href, 'https://store.example/fr/cart?section_id=template--123__help');
  assert.equal(requests[0].options.cache, 'no-store');
  assert.equal(requests[0].options.referrerPolicy, 'no-referrer');
  edit();
  assert.ok(requests[0].options.signal.aborted);
  await saved();
  requests[1].finish('unavailable');
  requests[0].finish();
  await tick();
  assert.equal(host.action, undefined);
  error.textContent = 'Out of stock';
  await saved();
  assert.equal(requests.length, 2);
  error.textContent = '';
  await saved();
  requests[2].finish();
  await tick();
  assert.equal(host.action, 'local links');
});

test('Dawn clears on Shopify cart events and ignores a late save after pagehide', async () => {
  for (const type of ['lines-update', 'error', 'discount-update']) {
    const { host, callbacks } = await pageCart();
    callbacks['shopify:cart:' + type]();
    assert.equal(host.action, undefined);
  }
  const { host, callbacks, saved, requests } = await pageCart();
  callbacks.pagehide();
  await saved();
  assert.equal(requests.length, 0);
  assert.equal(host.action, undefined);
});

test('Dawn ignores an older section and unsupported cart controls', async () => {
  for (const options of [{ legacy: true }, { blocked: true }]) {
    const { host, requests } = await pageCart(options);
    assert.equal(host.action, undefined);
    assert.equal(requests.length, 0);
  }
});

test('Dawn retires funding on full-cart and popup submits without canceling checkout', async () => {
  for (const id of ['cart', 'cart-notification-form']) {
    const { host, callbacks, requests, saved } = await pageCart();
    callbacks.submit({ target: { id: 'newsletter' } });
    assert.equal(host.action, 'local links');
    const market = host.market;
    callbacks.submit({ target: { id }, preventDefault: assert.fail });
    assert.equal(host.action, undefined);
    assert.equal(market.href, undefined);
    await saved();
    assert.equal(requests.length, 0);
  }
});

test('a checkout submit aborts a pending section read and suppresses a late reply', async () => {
  const { host, callbacks, requests, edit, saved, tick } = await pageCart();
  edit();
  await saved();
  callbacks.submit({ target: { id: 'cart' }, preventDefault: assert.fail });
  assert.equal(requests[0].options.signal.aborted, true);
  requests[0].finish();
  await tick();
  assert.equal(host.action, undefined);
});

test('Dawn rechecks the visible cart and selected link before opening or dragging a market', async () => {
  for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    for (const change of [
      ({ input }) => { input.value = '51'; },
      ({ input }) => { input.defaultValue = input.value = '2'; },
      ({ error }) => { error.textContent = 'Out of stock'; },
      ({ saves }) => { saves.add('pending'); },
      ({ host }) => { host.market.href = 'https://example.invalid/'; },
    ]) {
      const fixture = await pageCart();
      const { host, requests } = fixture;
      const market = host.market;
      market.fire(type, assert.fail);
      assert.equal(host.action, 'local links');
      change(fixture);
      let blocked = false;
      market.fire(type, () => { blocked = true; });
      assert.equal(blocked, true);
      assert.equal(market.href, undefined);
      assert.equal(host.action, undefined);
      assert.equal(requests.length, 0);
    }
  }
});

test('Dawn blocks copied markets in sticky summaries and keeps the original and ordinary links usable', async () => {
  const { host, copies } = await pageCart();
  const original = host.market;
  const ordinary = original.cloneNode();
  ordinary.removeAttribute('data-bitpont-dawn-market');
  copies.push(ordinary);
  for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    const copy = original.cloneNode();
    copies.push(copy);
    let blocked = false;
    copy.fire(type, () => { blocked = true; });
    assert.equal(blocked, true, type);
    assert.equal(copy.href, undefined);
    ordinary.fire(type, assert.fail);
    original.fire(type, assert.fail);
    assert.equal(host.market, original);
    assert.equal(original.href, ordinary.href);
  }
});

test('Dawn retires copies with the cart and leaves unrelated links alone', async () => {
  for (const retire of [
    ({ edit }) => edit(),
    ({ saved }) => saved(),
    ({ callbacks }) => callbacks.pagehide(),
    ({ callbacks }) => callbacks['shopify:cart:error'](),
    ({ callbacks }) => callbacks.submit({ target: { id: 'cart' }, preventDefault: assert.fail }),
    ({ callbacks }) => callbacks.submit({ target: { id: 'cart-notification-form' }, preventDefault: assert.fail })
  ]) {
    const fixture = await pageCart();
    const { host, copies, requests, tick } = fixture;
    const original = host.market;
    const ordinary = original.cloneNode();
    ordinary.removeAttribute('data-bitpont-dawn-market');
    const copy = original.cloneNode();
    copies.push(ordinary, copy);
    await retire(fixture);
    assert.equal(original.href, undefined);
    assert.equal(copy.href, undefined);
    assert.ok(ordinary.href);
    requests[0]?.finish();
    await tick();
  }
});

test('a cached Dawn copy inserted after a fresh check cannot reuse or clear the new market', async () => {
  const { host, copies, edit, saved, requests, tick } = await pageCart();
  const cached = host.market.cloneNode();
  edit();
  await saved();
  requests[0].finish();
  await tick();
  assert.equal(host.market.href, cached.href);
  for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    const copy = cached.cloneNode();
    copies.push(copy);
    let blocked = false;
    copy.fire(type, () => { blocked = true; });
    assert.ok(blocked, type);
    assert.equal(copy.href, undefined);
    host.market.fire(type, assert.fail);
    assert.equal(host.market.href, cached.href);
  }
});

test('a late section response cannot validate a silently replaced quantity', async () => {
  const { host, input, edit, saved, requests, tick } = await pageCart();
  edit();
  await saved();
  input.defaultValue = input.value = '51';
  requests[0].finish();
  await tick();
  assert.equal(host.action, undefined);
});

test('a detached link cannot open or clear a newly validated cart', async () => {
  const { host, edit, saved, requests, tick } = await pageCart();
  const old = host.market;
  edit();
  assert.equal(old.href, undefined);
  await saved();
  requests[0].finish();
  await tick();
  assert.notEqual(host.market, old);
  let blocked = false;
  old.fire('click', () => { blocked = true; });
  assert.ok(blocked);
  host.market.fire('click', assert.fail);
  assert.equal(host.action, 'local links');
});

test('a product submit hides help without waiting for a Shopify event or response', async () => {
  const { host, callbacks, requests, edit, saved } = await pageCart();
  assert.equal(host.action, 'local links');
  callbacks.submit({ target: { closest: selector => selector === 'product-form' } });
  assert.equal(host.action, undefined);
  callbacks['shopify:cart:error']();
  edit();
  await saved();
  assert.equal(requests.length, 0);
  assert.equal(host.action, undefined);
});

test('a late quantity response cannot restore help after another cart mutation', async () => {
  for (const source of ['product-form', 'quick-add', 'external-refresh']) {
    const { host, callbacks, requests, edit, saved, tick } = await pageCart();
    edit();
    await saved();
    callbacks['cart-update']({ source, cartData: { item_count: 2 } });
    assert.ok(requests[0].options.signal.aborted);
    requests[0].finish();
    await tick();
    assert.equal(host.action, undefined);
    edit();
    await saved();
    assert.equal(requests.length, 1);
  }
});
