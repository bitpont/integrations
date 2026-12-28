// Run from the isolated fixture created by tests/vue-funding.sh.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const server = process.argv[2] === '--ssr';
const warnings = [];
if (!server) {
  // Render in a separate process with no window or document.
  const html = execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--ssr'], { encoding: 'utf8' });
  assert.equal(html, '<div></div>');
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM('<main>' + html + '</main>', { url: 'https://checkout.example/' });
  for (const key of ['window', 'document', 'Node', 'Element', 'SVGElement', 'HTMLElement']) {
    globalThis[key] = window[key];
  }
}

const { createSSRApp, h, KeepAlive, nextTick, reactive } = await import('vue');
const { BitpontFundingReview: Review } = await import('./vue.mjs');
const network = 'eip155:8453';
const asset = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const native = '0x' + '0'.repeat(40);
const from = 'eip155:42161';
const calls = [];
const read = (terms, signal) => new Promise(resolve => calls.push({ terms, signal, resolve }));
const state = reactive({
  enabled: true, visible: true, mode: 'usdc', sourceRevision: 0,
  order: { accountId: 'private-a', network, asset, amount: '1000000', expiresAt: Date.now() + 60000 }
});
const app = () => createSSRApp({
  render: () => h(KeepAlive, null, {
    default: () => state.visible ? h(Review, {
      enabled: state.enabled, mode: state.mode, sourceRevision: state.sourceRevision, order: state.order, read
    }) : null
  })
});

if (server) {
  const { renderToString } = await import('vue/server-renderer');
  state.enabled = false;
  assert.equal(await renderToString(app()), '<!---->');
  state.enabled = true;
  process.stdout.write(await renderToString(app()));
  assert.equal(calls.length, 0);
} else {
  const root = document.querySelector('main');
  const instance = app();
  instance.config.warnHandler = message => warnings.push(message);
  instance.mount(root);
  await nextTick();
  const link = () => root.querySelector('a[href*="/bridge/"]');
  const check = () => root.querySelector('button').click();
  const status = () => root.querySelector('[role=status]').textContent;

  async function finish(index, units = '12', wei = '1') {
    const { terms: { accountId }, resolve } = calls.at(index);
    resolve({
      validUntil: Date.now() + 30000,
      usdc: { accountId, network, asset, units },
      gas: { accountId, network, asset: native, units: wei, requiredWei: '2' },
      source: { network: from, asset: native, amount: '10',
        gas: { accountId, network: from, asset: native, units: '15', requiredUnits: '5', requiredWei: '5' } }
    });
    await nextTick();
  }

  try {
    assert.equal(calls.length, 0);
    check();
    state.order.accountId = 'private-b';
    await nextTick();
    assert.equal(calls[0].signal.aborted, true);
    await finish(0);
    assert.equal(link(), null);

    check();
    assert.equal(calls[1].terms.accountId, 'private-b');
    await finish(1);
    assert.equal(link().href, 'https://www.bitpont.com/bridge/arbitrum/eth/base/usdc/#bridgeTicket');
    assert.equal(link().rel, 'noopener noreferrer');
    assert.ok(root.querySelector('a[href="https://www.bitpont.com/fees/"]'));
    assert.ok(!root.innerHTML.includes('private-'));

    state.sourceRevision++;
    await nextTick();
    assert.equal(link(), null);
    check();
    await finish(-1, '1000000');
    assert.match(status(), /fresh payment request/);
    assert.equal(link(), null);

    state.mode = 'gas';
    await nextTick();
    check();
    await finish(-1, '1000000');
    assert.equal(link().href, 'https://www.bitpont.com/bridge/arbitrum/eth/base/eth/#bridgeTicket');
    check();
    state.visible = false;
    await nextTick();
    assert.equal(calls.at(-1).signal.aborted, true);
    await finish(-1, '1000000');
    state.visible = true;
    await nextTick();
    await nextTick();
    assert.equal(link(), null);
    assert.equal(calls.length, 5);

    check();
    state.enabled = false;
    await nextTick();
    assert.equal(calls.at(-1).signal.aborted, true);
    await finish(-1);
    assert.equal(root.querySelector('button'), null);
    state.order.asset = native;
    state.enabled = true;
    await nextTick();
    assert.equal(root.querySelector('button'), null);
    state.order.asset = asset;
    await nextTick();
    check();
    root.querySelector('button:last-child').click();
    assert.equal(calls.at(-1).signal.aborted, true);
    await finish(-1);
    assert.equal(root.querySelector('button'), null);
    state.sourceRevision++;
    await nextTick();
    check();
    assert.deepEqual(warnings, []);
  } finally {
    instance.unmount();
    window.close();
  }
  assert.equal(calls.at(-1).signal.aborted, true);
  console.log('Vue funding review passed SSR, hydration, balance, account, source, gas, KeepAlive and cancellation checks.');
}
