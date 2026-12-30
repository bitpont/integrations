import test from 'node:test';
import assert from 'node:assert/strict';
import { markets } from '../examples/usdc-funding/funding.mjs';

// Exercise the element's lifecycle without a browser, network or wallet.
class Root {
  replaceChildren() { this.select = this.action = undefined; }
  set innerHTML(markup) {
    assert.match(markup, /<select>/);
    this.select = Object.assign(new EventTarget(), {
      options: [], selectedIndex: 0, add(option) { this.options.push(option); }
    });
    this.action = Object.assign(new EventTarget(), { removeAttribute(name) { delete this[name]; } });
  }
  querySelector(selector) { return selector === 'select' ? this.select : this.action; }
  contains(node) { return node === this.select || node === this.action; }
}

let Panel;
globalThis.HTMLElement = class {
  attributes = new Map();
  isConnected = true;
  attachShadow() { this.shadowRoot = new Root(); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.attributes.has(key); }
  set(key, value) {
    if (value === null) this.attributes.delete(key);
    else this.attributes.set(key, value);
    this.attributeChangedCallback(key);
  }
};
globalThis.Option = class { constructor(text) { this.text = text; } };
globalThis.customElements = { define(name, element) {
  assert.equal(name, 'bitpont-usdc-funding');
  Panel = element;
} };
await import('../examples/usdc-funding/element.mjs');
test.after(() => {
  delete globalThis.HTMLElement;
  delete globalThis.Option;
  delete globalThis.customElements;
});

function receive(panel, name) {
  const market = markets.find(m => m.name === name);
  panel.set('network', market.network);
  panel.set('asset', market.asset);
}

function choose(select, text) {
  select.selectedIndex = select.options.findIndex(o => o.text === text);
  assert.notEqual(select.selectedIndex, -1);
  select.dispatchEvent(new Event('change'));
}

function current(panel, text, path) {
  const { select, action } = panel.shadowRoot;
  assert.equal(select.options[select.selectedIndex].text, text);
  assert.equal(action.href, 'https://www.bitpont.com' + path);
  assert.ok(!action.hidden);
}

test('changing destination keeps the chosen USDC network through an invalid intermediate pair', () => {
  const panel = new Panel();
  receive(panel, 'Base');
  current(panel, 'ETH on Base', '/swap/base/eth/usdc/#swap-workspace');
  choose(panel.shadowRoot.select, 'USDC on Solana');
  panel.set('asset', markets.find(m => m.name === 'Ethereum').asset);
  assert.equal(panel.shadowRoot.action, undefined);
  panel.set('network', 'eip155:1');
  current(panel, 'USDC on Solana', '/bridge/solana/usdc/ethereum/usdc/#bridgeTicket');
});

test('same-network USDC asks for another source and cannot reuse a detached control', () => {
  const panel = new Panel();
  receive(panel, 'Base');
  const { select, action } = panel.shadowRoot;
  choose(select, 'USDC on Ethereum');
  receive(panel, 'Ethereum');
  assert.equal(panel.shadowRoot.action.href, undefined);
  assert.equal(panel.shadowRoot.action.hidden, true);
  assert.equal(action.href, undefined);
  choose(panel.shadowRoot.select, 'USDC on Base');
  choose(select, 'USDC on Solana');
  receive(panel, 'Polygon');
  current(panel, 'USDC on Base', '/bridge/base/usdc/polygon/usdc/#bridgeTicket');
});

test('ETH on Ethereum remains distinct from ETH on Base and USDC on Ethereum', () => {
  const panel = new Panel();
  receive(panel, 'Base');
  panel.set('native-bridges', '');
  choose(panel.shadowRoot.select, 'ETH on Ethereum');
  panel.set('native-bridges', null);
  assert.equal(panel.shadowRoot.action.href, undefined);
  receive(panel, 'Ethereum');
  current(panel, 'ETH on Ethereum', '/swap/ethereum/eth/usdc/#swap-workspace');
  panel.set('native-bridges', '');
  receive(panel, 'Base');
  current(panel, 'ETH on Ethereum', '/bridge/ethereum/eth/base/usdc/#bridgeTicket');
});

test('input updates the route before change and a silent selection needs a fresh action', () => {
  for (const type of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
    const panel = new Panel();
    receive(panel, 'Base');
    const { select, action } = panel.shadowRoot;
    select.selectedIndex = select.options.findIndex(o => o.text === 'USDC on Ethereum');
    select.dispatchEvent(new Event('input'));
    current(panel, 'USDC on Ethereum', '/bridge/ethereum/usdc/base/usdc/#bridgeTicket');
    select.selectedIndex = 0;
    const activate = () => action.dispatchEvent(new Event(type, { cancelable: true }));
    assert.equal(activate(), false);
    current(panel, 'ETH on Base', '/swap/base/eth/usdc/#swap-workspace');
    assert.equal(activate(), true);
    select.selectedIndex = -1;
    assert.equal(activate(), false);
    assert.equal(action.href, undefined);
    assert.ok(action.hidden);
  }
});
