import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const addon = readFileSync(new URL('../examples/wordpress/coinbase/bitpont-base-help.php', import.meta.url), 'utf8');
const fragment = '.woocommerce-checkout-payment';
// Use the add-on's static description for simulated review responses.
const markup = addon.match(/'<details class="bitpont-base-help"[\s\S]*?<\/details>'/)?.[0]
  .slice(1, -1).replace(/'\s*\.\s*'/g, '');
assert.ok(markup);
const success = { result: 'success', has_errors: false, reload: false, fragments: { [fragment]: markup } };

function checkout() {
  const script = addon.match(/<<<'JS'\n([\s\S]*?)\nJS\b/)?.[1];
  assert.ok(script, 'The checkout must wait for a current review before displaying funding');
  const handlers = new Map();
  const items = Array.from(markup.matchAll(/<li hidden data-source="([^"]+)"><a [^>]+href="([^"]+)"/g),
    ([, source, href]) => {
      const item = { hidden: true, dataset: { source }, querySelector: s => s === 'a' ? item.link : null };
      item.link = { href, target: '_blank', rel: 'noopener noreferrer', closest: s => s === 'li' ? item : null };
      return item;
    });
  let picker, jqueryChange;
  const list = { children: items,
    addEventListener(type, fn) { on(this, type, fn); },
    before(label) { assert.ok(label.children.includes(picker)); } };
  const panel = { dataset: { picker: /data-picker="([^"]+)/.exec(markup)[1] }, open: false, hidden: true,
    querySelector: s => s === 'ul.bitpont-sources' ? list : s === 'select' ? panel.replacement || picker : null };
  const method = { checked: true, disabled: false,
    matches: s => s === ':disabled' && (method.disabled || method.locked) };
  const form = {
    querySelector(selector) {
      if (selector === '#payment_method_coinbase_commerce_gateway') return method;
      if (selector === '.payment_box.payment_method_coinbase_commerce_gateway .bitpont-base-help') return panel;
      throw new Error(selector);
    },
    classList: { contains: name => name === 'processing' && Boolean(form.processing) }
  };
  const copies = [];
  const capture = new Map();
  const document = {
    addEventListener(type, fn, useCapture) { if (useCapture) capture.set(type, fn); },
    querySelectorAll(selector) {
      return selector === '.bitpont-base-help[data-bitpont-mounted]' ? [panel, ...copies] : [];
    },
    body: {}, querySelector: s => s === 'form.checkout' ? form : null,
    createElement(tag) {
      if (tag === 'label') return { append(...children) { this.children = children; } };
      assert.equal(tag, 'select');
      picker = { selectedIndex: 0, options: [], add(option) { this.options.push(option); },
        matches: s => s === ':disabled' && (picker.disabled || picker.locked),
        addEventListener(event, fn) { on(this, event, fn); } };
      return picker;
    }
  };
  function on(target, events, fn) {
    for (const event of events.split(' ')) handlers.set(event, { target, fn });
  }
  function emit(target, event, ...args) {
    const handler = handlers.get(event);
    assert.equal(handler?.target, target, event);
    return handler.fn(...args);
  }
  function jQuery(target) {
    if (typeof target === 'function') return target(jQuery);
    return { on(events, fn) {
      if (target === picker && events.split(' ').includes('change')) jqueryChange = fn;
      on(target, events, fn);
      return this;
    } };
  }
  const window = { addEventListener(name, fn) { on(window, name, fn); } };
  function Option(text, value = text) { Object.assign(this, { text, value }); }
  runInNewContext(script, { document, window, jQuery, Option });
  function send(action = 'update_order_review') {
    let finish, complete;
    const xhr = { done(fn) { finish = fn; }, always(fn) { complete = fn; } };
    emit(document, 'ajaxSend', {}, xhr, { url: '/store/?wc-ajax=' + action + '&locale=en' });
    return body => { finish?.(body); complete?.(); };
  }
  const signal = event => emit(document.body, event, {});
  const refresh = () => { signal('update_checkout'); send()(success); };
  return { panel, method, form, signal, send, refresh, items,
    mirror(index) {
      const link = { href: items[index - 1].link.href, removeAttribute(key) { delete this[key]; } };
      const copy = { dataset: { ...panel.dataset }, open: true, hidden: false, link,
        querySelectorAll: selector => selector === '.bitpont-sources a' ? [link] : [] };
      copies.push(copy);
      link.closest = selector => selector === '.bitpont-base-help[data-bitpont-mounted]' ? copy : null;
      copy.activate = type => {
        let allowed = true;
        capture.get(type)?.({ type, button: type === 'mouseup' ? 2 : 0,
          target: { closest: s => s === '.bitpont-sources a' ? link : null },
          preventDefault() { allowed = false; } });
        return allowed;
      };
      return copy;
    },
    get picker() { return picker; },
    choose(index) { picker.selectedIndex = index; emit(picker, 'change'); },
    input(index) { picker.selectedIndex = index; emit(picker, 'input'); },
    activate(index, type) {
      let allowed = true;
      emit(list, type, { type, button: type === 'mouseup' ? 2 : 0,
        target: { closest: s => s === 'a' ? items[index - 1].link : s === 'li' ? items[index - 1] : null },
        preventDefault() { allowed = false; } });
      return allowed;
    },
    jqueryChoose(index) { picker.selectedIndex = index; jqueryChange?.(); },
    visible: () => items.filter(item => !item.hidden).map(item => item.link.href),
    submit: () => emit(form, 'checkout_place_order', {}),
    nativeSubmit: () => emit(form, 'submit', {}),
    resetForm: () => emit(form, 'reset', {}),
    restore: () => emit(window, 'pageshow', { persisted: true }) };
}

test('the classic payment panel starts hidden and gives market links room to tap', () => {
  assert.match(markup, /^<details class="bitpont-base-help"[^>]* hidden>/);
  assert.match(addon, /summary[^}]+min-height:\s*44px/);
  assert.match(addon, /li a[^}]+min-height:\s*44px/);
});

test('a pending or failed review hides the old links until a successful refresh', () => {
  const c = checkout();
  c.refresh();
  assert.equal(c.panel.hidden, false);
  c.panel.open = true;
  c.signal('update_checkout');
  assert.equal(c.panel.hidden, true);
  assert.equal(c.panel.open, false);
  c.send(); // A transport failure never calls done.
  c.send('other')(success);
  assert.equal(c.panel.hidden, true);
  c.refresh();
  assert.equal(c.panel.hidden, false);
});

test('errors, reloads and missing or ineligible payment fragments keep the links hidden', () => {
  const c = checkout();
  for (const data of [null, {}, { ...success, result: 'failure' }, { ...success, has_errors: true },
    { ...success, reload: true }, { ...success, fragments: {} },
    { ...success, fragments: { [fragment]: '<div>No payment needed</div>' } }]) {
    c.refresh();
    c.send()(data);
    assert.equal(c.panel.hidden, true);
  }
});

test('a late response cannot restore an older cart or a restored page', () => {
  const c = checkout();
  const old = c.send();
  c.send()({ ...success, result: 'failure' });
  old(success);
  assert.equal(c.panel.hidden, true);
  const pending = c.send();
  c.restore();
  pending(success);
  assert.equal(c.panel.hidden, true);
  c.refresh();
  assert.equal(c.panel.hidden, false);
  c.restore();
  assert.equal(c.panel.hidden, true);
});

test('switches, coupons and order submission invalidate the relevant funding controls', () => {
  const c = checkout();
  c.refresh();
  for (const [checked, disabled, hidden] of [[false, false, true], [true, true, true], [true, false, false]]) {
    Object.assign(c.method, { checked, disabled });
    c.signal('payment_method_selected');
    assert.equal(c.panel.hidden, hidden);
  }
  for (const action of ['apply_coupon', 'remove_coupon']) {
    c.send(action)({ result: 'success' });
    assert.equal(c.panel.hidden, true);
    c.refresh();
  }
  assert.equal(c.submit(), undefined);
  assert.equal(c.panel.hidden, true);
  c.form.processing = true;
  c.refresh();
  assert.equal(c.panel.hidden, true);
  c.form.processing = false;
  c.refresh();
  c.signal('checkout_error');
  assert.equal(c.panel.hidden, true);
});

test('only an explicit local source choice reveals the matching fixed market', () => {
  const c = checkout();
  c.refresh();
  assert.ok(c.picker);
  assert.equal(c.picker.name, undefined);
  assert.equal(c.picker.id, undefined);
  assert.equal(c.picker.required, undefined);
  assert.equal(c.picker.options[0].value, '');
  assert.equal(c.picker.options[0].text, 'Choose a source');
  assert.deepEqual(c.visible(), []);
  const sources = ['ETH on Base', 'USDC on Ethereum', 'USDC on Arbitrum One',
    'USDC on OP Mainnet', 'USDC on Solana', 'BNB Binance-Peg USDC', 'USDC on Polygon PoS', 'USDC on Avalanche'];
  assert.deepEqual(c.picker.options.slice(1).map(o => o.text), sources);
  for (const [i, chain] of ['base', 'ethereum', 'arbitrum', 'optimism', 'solana', 'evm-56', 'polygon', 'avalanche'].entries()) {
    c.choose(i + 1);
    const path = i ? 'bridge/' + chain + '/usdc/base/usdc/#sourceToken' : 'swap/base/eth/usdc/#swap-workspace';
    assert.deepEqual(c.visible(), ['https://www.bitpont.com/' + path]);
  }
  c.choose(0);
  assert.deepEqual(c.visible(), []);
});

test('Polygon and Avalanche stay distinct through source changes and payment refreshes', () => {
  const c = checkout();
  c.refresh();
  c.panel.open = true;
  for (const [index, chain] of [[7, 'polygon'], [8, 'avalanche']]) {
    c.jqueryChoose(index);
    assert.deepEqual(c.visible(), ['https://www.bitpont.com/bridge/' + chain + '/usdc/base/usdc/#sourceToken']);
    assert.equal(c.activate(index, 'click'), true);
    assert.equal(c.activate(index === 7 ? 8 : 7, 'click'), false);
    assert.deepEqual(c.visible(), []);
    c.choose(index);
    c.refresh();
    assert.deepEqual(c.visible(), []);
    assert.equal(c.picker.selectedIndex, 0);
    c.panel.open = true;
  }
});

test('review invalidation clears the choice even if the payment fragment is reused', () => {
  const c = checkout();
  c.refresh();
  const picker = c.picker;
  for (const invalidate of [() => { c.method.checked = false; c.signal('payment_method_selected'); },
    () => c.signal('checkout_error'), () => c.send('apply_coupon')({}), () => c.send(), c.restore, c.submit]) {
    c.choose(3);
    assert.equal(c.visible().length, 1);
    invalidate();
    assert.equal(c.panel.hidden, true);
    assert.equal(picker.selectedIndex, 0);
    assert.deepEqual(c.visible(), []);
    c.method.checked = true;
    c.refresh();
    assert.equal(c.panel.hidden, false);
    assert.equal(c.picker, picker);
    assert.deepEqual(c.visible(), []);
  }
});

test('older cached responses or incomplete source lists never expose a partial picker', () => {
  const c = checkout();
  c.send()({ ...success, fragments: { [fragment]: '<details class="bitpont-base-help" hidden></details>' } });
  assert.equal(c.panel.hidden, true);
  c.items.pop();
  c.refresh();
  assert.equal(c.panel.hidden, true);
});

test('a native form reset discards the old route without waiting for a select change', () => {
  const c = checkout();
  c.refresh();
  c.choose(4);
  assert.equal(c.visible().length, 1);
  c.resetForm();
  assert.equal(c.panel.hidden, true);
  assert.deepEqual(c.visible(), []);
  c.refresh();
  assert.equal(c.picker.selectedIndex, 0);
  assert.deepEqual(c.visible(), []);
});

test('theme changes and clearing the source through jQuery cannot leave an old link', () => {
  const c = checkout();
  c.refresh();
  c.choose(5);
  c.jqueryChoose(2);
  assert.deepEqual(c.visible(), ['https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#sourceToken']);
  c.jqueryChoose(0);
  assert.deepEqual(c.visible(), []);
});

test('the original option identifies its market even after a theme inserts another choice', () => {
  const c = checkout();
  c.refresh();
  c.picker.options.splice(1, 0, { text: 'ETH on Base', value: 'ETH on Base' });
  c.choose(1);
  assert.deepEqual(c.visible(), []);
  c.choose(2);
  assert.deepEqual(c.visible(), ['https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace']);
  c.picker.options[2].text = 'USDC on Ethereum';
  c.choose(2);
  assert.deepEqual(c.visible(), []);
  c.choose(-1);
  assert.deepEqual(c.visible(), []);
});

test('a cached six-market panel or response cannot mix with the eight-market picker', () => {
  for (const version of ['source', 'source-v2']) {
    const c = checkout();
    c.panel.dataset.picker = version;
    c.refresh();
    assert.equal(c.panel.hidden, true);
    const current = checkout();
    current.refresh();
    current.choose(2);
    current.send()({ ...success, fragments: { [fragment]: markup.replace('source-v3', version) } });
    assert.equal(current.panel.hidden, true);
    assert.deepEqual(current.visible(), []);
  }
});

test('stale links are blocked even when a theme changes the checkout silently', () => {
  for (const type of ['click', 'auxclick', 'contextmenu', 'mouseup']) {
    const c = checkout();
    for (const change of [() => { c.picker.selectedIndex = 0; }, () => { c.picker.selectedIndex = 4; },
      () => { c.method.checked = false; }, () => { c.method.disabled = true; }, () => { c.form.processing = true; }]) {
      Object.assign(c.method, { checked: true, disabled: false });
      c.form.processing = false;
      c.refresh();
      c.panel.open = true;
      c.choose(2);
      assert.equal(c.activate(2, type), true);
      change();
      assert.equal(c.activate(2, type), false);
      assert.deepEqual(c.visible(), []);
    }
  }
});

test('a WooCommerce notice without an order error keeps the refreshed picker available', () => {
  const c = checkout();
  c.refresh();
  c.choose(2);
  const notice = { ...success, result: 'failure', has_errors: false,
    messages: '<div class="woocommerce-message" role="alert">Coupon applied</div>' };
  c.send()(notice);
  assert.equal(c.panel.hidden, false);
  assert.deepEqual(c.visible(), []);
  assert.equal(c.picker.selectedIndex, 0);
  c.choose(3);
  assert.equal(c.visible().length, 1);
  const old = c.send();
  c.send()({ ...notice, has_errors: true });
  old(notice);
  assert.equal(c.panel.hidden, true);
  for (const change of [{ has_errors: true }, { has_errors: undefined }, { has_errors: 'false' },
    { has_errors: 0 }, { result: 'unknown' }, { reload: true }, { messages: '' }, { messages: ' ' }, { messages: null }, { messages: {} }, { fragments: {} }]) {
    c.refresh();
    c.choose(5);
    c.send()({ ...notice, ...change });
    assert.equal(c.panel.hidden, true);
    assert.deepEqual(c.visible(), []);
  }
});

test('a rewritten market or lost tab isolation cannot open from the picker', () => {
  for (const type of ['click', 'auxclick', 'contextmenu', 'mouseup']) {
    for (const key of ['href', 'target', 'rel']) {
      const c = checkout();
      c.refresh();
      c.panel.open = true;
      c.choose(2);
      assert.equal(c.activate(2, type), true);
      c.items[1].link[key] = key === 'href' ? c.items[4].link.href : '';
      assert.equal(c.activate(2, type), false);
      assert.deepEqual(c.visible(), []);
    }
  }
});

test('input updates or clears the market before change fires', () => {
  const c = checkout();
  c.refresh();
  c.panel.open = true;
  for (let from = 1; from <= 8; from++) {
    for (let to = 0; to <= 8; to++) {
      c.choose(from);
      c.input(to);
      assert.deepEqual(c.visible(), to ? [c.items[to - 1].link.href] : []);
      if (to) assert.equal(c.activate(to, 'click'), true);
    }
  }
});

test('a replaced picker or a disabled fieldset cannot authorize a stale link', () => {
  for (const type of ['click', 'auxclick', 'contextmenu', 'mouseup']) {
    for (const control of ['replacement', 'picker', 'method']) {
      const c = checkout();
      c.refresh();
      c.panel.open = true;
      c.choose(5);
      if (control === 'replacement') c.panel.replacement = { selectedIndex: 2 };
      else c[control].locked = true;
      assert.equal(c.activate(5, type), false);
      assert.deepEqual(c.visible(), []);
    }
  }
});

test('a native submit clears the source without waiting for checkout_place_order', () => {
  const c = checkout();
  c.refresh();
  c.panel.open = true;
  c.choose(2);
  assert.equal(c.nativeSubmit(), undefined);
  assert.equal(c.panel.hidden, true);
  assert.deepEqual(c.visible(), []);
  c.refresh();
  assert.equal(c.picker.selectedIndex, 0);
});

test('only a review started after all coupon requests settle can restore funding', () => {
  const c = checkout();
  c.refresh();
  c.choose(5);
  const apply = c.send('apply_coupon');
  const remove = c.send('remove_coupon');
  c.refresh();
  assert.equal(c.panel.hidden, true);
  apply({ result: 'success' });
  const stale = c.send();
  c.refresh();
  assert.equal(c.panel.hidden, true);
  const late = c.send();
  remove(); // Transport errors still settle the request.
  late(success);
  assert.equal(c.panel.hidden, true);
  assert.deepEqual(c.visible(), []);
  c.refresh();
  assert.equal(c.panel.hidden, false);
  assert.equal(c.picker.selectedIndex, 0);
  c.choose(7);
  stale(success);
  assert.deepEqual(c.visible(), [c.items[6].link.href]);
});

test('copied order summaries cannot send shoppers to a market or reset the original picker', () => {
  for (const type of ['click', 'auxclick', 'contextmenu', 'mouseup', 'dragstart']) {
    const c = checkout();
    c.refresh();
    c.panel.open = true;
    for (let i = 1; i <= 8; i++) {
      c.choose(i);
      const copy = c.mirror(i);
      assert.equal(copy.activate(type), false);
      assert.equal(copy.link.href, undefined);
      assert.equal(copy.hidden, true);
      assert.equal(c.activate(i, type), true);
    }
  }
});

test('retire a copied market on checkout changes and allow a fresh choice', () => {
  for (const change of [c => c.choose(0), c => c.input(3), c => c.send(),
    c => c.resetForm(), c => c.submit(), c => {
      c.method.checked = false;
      c.signal('payment_method_selected');
    }]) {
    const c = checkout();
    c.refresh();
    c.panel.open = true;
    c.choose(5);
    const copy = c.mirror(5);
    change(c);
    assert.equal(copy.hidden, true);
    assert.equal(copy.open, false);
    assert.equal(copy.link.href, undefined);
    c.method.checked = true;
    c.refresh();
    c.panel.open = true;
    c.choose(6);
    assert.equal(c.activate(6, 'click'), true);
    c.picker.selectedIndex = 5;
    assert.equal(c.activate(6, 'dragstart'), false);
  }
});
