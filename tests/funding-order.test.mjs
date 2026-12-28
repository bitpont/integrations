import test from 'node:test';
import assert from 'node:assert/strict';
import { markets } from '../examples/usdc-funding/funding.mjs';
import { mountGasReview, mountUsdcReview } from '../examples/usdc-funding/source-panel.mjs';

// Exercise the button, including the point at which the host read begins.
function check(mount, order) {
  const doc = new EventTarget();
  doc.defaultView = new EventTarget();
  doc.createElement = () => Object.assign(new EventTarget(), {
    setAttribute() {},
    replaceChildren(...children) { this.children = children; }
  });
  const root = doc.createElement();
  root.ownerDocument = doc;
  let reads = 0;
  const panel = mount(root, order, () => { reads++; });
  const [, button] = root.children;
  assert.equal(reads, 0);
  button.dispatchEvent(new Event('click'));
  panel.destroy();
  return reads;
}

const [base, solana, ethereum] = markets;
const order = market => ({
  network: market.network, asset: market.asset, amount: '1000000',
  accountId: 'local', expiresAt: Date.now() + 60000
});

test('reject invalid or expired funding terms before any wallet read', () => {
  for (const mount of [mountUsdcReview, mountGasReview]) {
    for (const patch of [
      { accountId: ' ' }, { asset: 'USDC' }, { asset: ethereum.asset }, { network: 'eip155:5' },
      { amount: '0' }, { amount: '1.0' }, { amount: String(2n ** 256n) }, { expiresAt: Date.now() }
    ]) {
      assert.equal(check(mount, { ...order(base), ...patch }), 0, JSON.stringify(patch));
    }
    assert.equal(check(mount, order(base)), 1);
  }
});

test('apply the gas network restriction and Solana amount bound before reading', () => {
  assert.equal(check(mountGasReview, order(solana)), 0);
  assert.equal(check(mountUsdcReview, order(solana)), 1);
  assert.equal(check(mountUsdcReview, { ...order(solana), amount: String(2n ** 64n) }), 0);
});
