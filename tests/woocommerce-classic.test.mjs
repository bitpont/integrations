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
    ([, source, href]) => ({ hidden: true, dataset: { source }, href }));
  let picker;
  const list = { children: items, before(label) { assert.ok(label.children.includes(picker)); } };
  const panel = { open: false, hidden: true, querySelector: s => s === 'ul.bitpont-sources' ? list : null };
  const method = { checked: true, disabled: false };
  const form = {
    querySelector(selector) {
      if (selector === '#payment_method_coinbase_commerce_gateway') return method;
      if (selector === '.payment_box.payment_method_coinbase_commerce_gateway .bitpont-base-help') return panel;
      throw new Error(selector);
    },
    classList: { contains: name => name === 'processing' && Boolean(form.processing) }
  };
  const document = {
    body: {}, querySelector: s => s === 'form.checkout' ? form : null,
    createElement(tag) {
      if (tag === 'label') return { append(...children) { this.children = children; } };
      assert.equal(tag, 'select');
      picker = { selectedIndex: 0, options: [], add(option) { this.options.push(option); },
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
    return { on(events, fn) { on(target, events, fn); return this; } };
  }
  const window = { addEventListener(name, fn) { on(window, name, fn); } };
  function Option(text, value = text) { Object.assign(this, { text, value }); }
  runInNewContext(script, { document, window, jQuery, Option });
  function send(action = 'update_order_review') {
    let finish;
    const xhr = { done(fn) { finish = fn; } };
    emit(document, 'ajaxSend', {}, xhr, { url: '/store/?wc-ajax=' + action + '&locale=en' });
    return body => finish?.(body);
  }
  const signal = event => emit(document.body, event, {});
  const refresh = () => { signal('update_checkout'); send()(success); };
  return { panel, method, form, signal, send, refresh, items,
    get picker() { return picker; },
    choose(index) { picker.selectedIndex = index; emit(picker, 'change'); },
    visible: () => items.filter(item => !item.hidden).map(item => item.href),
    submit: () => emit(form, 'checkout_place_order', {}),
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
