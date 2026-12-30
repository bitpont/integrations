import { coinbaseFundingOrder, mountCoinbaseWallet } from './coinbase-checkout.mjs';
import { mountMipdFunding } from './mipd-funding.mjs';

// Fixed local fixtures only. No injected provider, remote RPC or account access.
const accountId = 'simulated-payer';
const payer = '0x' + 'ab'.repeat(20);
const base = { chain: '0x2105', asset: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' };
const bnb = { chain: '0x38', asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  gas: 'BNB', units: '2000000000000000', reserve: '0.002 BNB' };
const networks = new Map([
  ['bnb-usdc', bnb],
  ['avalanche-usdc', { chain: '0xa86a', asset: '0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e', gas: 'AVAX', units: '60000000000000000', reserve: '0.06 AVAX' }],
  ['polygon-usdc', { chain: '0x89', asset: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', gas: 'POL', units: '600000000000000000', reserve: '0.6 POL' }],
  ['arbitrum-usdc', { chain: '0xa4b1', asset: '0xaf88d065e77c8cc2239327c5edb3a432268e5831' }],
  ['optimism-usdc', { chain: '0xa', asset: '0x0b2c639c533813f4aa9d7837caf62653d097ff85' }],
  ['ethereum-usdc', { chain: '0x1', asset: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' }],
  ['base-eth', base]
]);
const panel = document.getElementById('panel');
const sample = document.getElementById('sample');
const source = document.getElementById('source');
const refresh = document.getElementById('refresh');
const notice = document.getElementById('notice');
let mounted, version = 0;

// Keep authenticated records on the merchant server in a real checkout.
// Return only the short-lived projection for this order and payer.
function readOrder(reviewId, changed = false, discount = false) {
  const requestedAt = Date.now();
  const status = sample.value === 'pending' ? 'pending' : sample.value === 'paid' ? 'settled' : 'open';
  const session = { accountId, reviewId, requestedAt, paymentMethod: 'base-usdc', environment: 'production' };
  const invoice = { decimals: 6, reviewId, accountId, status, amount: discount ? '18010000' : '25010000', expiresAt: requestedAt + 60000,
    asset: base.asset, network: 'eip155:8453', checkoutId: '0123456789abcdef01234567', recipient: '0x' + 'a'.repeat(40) };
  const checkout = { decimals: 6, id: invoice.checkoutId, status: status === 'open' ? 'ACTIVE' :
    status === 'pending' ? 'PROCESSING' : 'COMPLETED', network: 'base', tokenAddress: base.asset,
    currency: 'USDC', address: invoice.recipient, amount: changed ? '26.01' : discount ? '18.01' : '25.01',
    expiresAt: new Date(requestedAt + 90000).toISOString() };
  return coinbaseFundingOrder(checkout, invoice, session);
}

function fixture(network, selected, beforeBalance) {
  const events = new EventTarget();
  let accountReads = 0;
  const note = '0x70a08231' + payer.slice(2).padStart(64, '0');
  const height = network === base ? '0x100' : '0x200';
  const hex = n => '0x' + n.toString(16);
  return {
    on(name, fn) { events.addEventListener(name, fn); },
    removeListener(name, fn) { events.removeEventListener(name, fn); },
    async request({ method, params }) {
      if (method === 'eth_accounts' && selected) {
        const switched = sample.value === 'account' && ++accountReads % 2 === 0;
        return [switched ? '0x' + 'cd'.repeat(20) : payer];
      }
      if (method === 'eth_chainId') return selected && sample.value === 'wrong' ? (network === bnb ? '0x1' : '0x38') : network.chain;
      if (method === 'eth_getBlockByNumber' && params[0] === 'latest' && params[1] === false) {
        return { number: height, timestamp: hex(Math.floor(Date.now()/1000)) };
      }
      if (network === bnb && selected && method === 'eth_call' && params[1] === height &&
          params[0].to === bnb.asset && params[0].data === '0x313ce567') {
        return '0x' + (sample.value === 'precision' ? '06' : '12').padStart(64, '0');
      }
      if (params[1] === height && method === 'eth_call' &&
          params[0].to === network.asset && params[0].data === note) {
        if (network === base) beforeBalance();
        const units = network === base ? (sample.value === 'covered' ? 25010000 : 18010000) :
          network === bnb ? (sample.value === 'short-source' ? 7999999999999999999n : 9000000000000000000n) :
          (sample.value === 'short-source' ? 1000000 : 9000000);
        return '0x' + units.toString(16).padStart(64,'0');
      }
      if (selected && method === 'eth_getBalance' && params[1] === height && params[0] === payer)
        return sample.value === 'gas' ? '0x0' :
          network === bnb ? hex(3000000000000000n) :
          network.gas ? hex(BigInt(network.units) + 10n ** 16n) :
          hex(sample.value === 'short-source' && network === base ? 3000000000000000n : 11000000000000000n);
      throw new Error('Unsupported simulated balance request');
    }
  };
}

// The sample host owns the checkout controls. A browser can restore a
// selection without telling the panel that the order or source changed.
const knownOptions = new Map();
for (const field of [source, sample]) {
  for (const option of field.options) {
    knownOptions.set(option, { field, value: option.value, label: option.label });
  }
}
const price = document.querySelector('.price');
const orderLabel = document.getElementById('order');
const networkLabel = document.querySelector('.tag');
const feeNotice = document.querySelector('.note');
const originalNotice = feeNotice.textContent;
const minimum = document.getElementById('minimum'), minimumText = minimum.textContent;
const summary = document.getElementById('source-note');
function shown(node) {
  if (!node.isConnected ||
      node.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]')) return false;
  if (node.checkVisibility) return node.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const css = getComputedStyle(node);
  return css.display !== 'none' && css.visibility !== 'hidden' && css.visibility !== 'collapse' &&
    css.opacity !== '0' && css.contentVisibility !== 'hidden';
}
function currentField(field, value) {
  const choice = field.options[field.selectedIndex];
  const known = knownOptions.get(choice);
  if (!known || known.field !== field || known.value !== value ||
      field.matches(':disabled') || field.multiple || field.value !== value ||
      document.querySelectorAll('#' + field.id).length !== 1 || !shown(field)) return false;
  // Closed native options may lack a layout box even when selectable.
  return choice.label === known.label && choice.textContent === known.label &&
    !choice.childElementCount && !choice.hidden && !choice.matches(':disabled');
}
function currentText(node, expected) {
  return !node.childElementCount && node.textContent === expected && shown(node);
}
function currentCheckout(scenario, kind, expectedPrice, heading, note) {
  return currentField(sample, scenario) && currentField(source, kind) &&
    currentText(price, expectedPrice) && currentText(orderLabel, heading) &&
    currentText(summary, note) && (!panel.querySelector('div > a') || currentText(minimum, minimumText)) &&
    currentText(networkLabel, 'Base') && currentText(feeNotice, originalNotice);
}

let revealReview = false;
function prepare(explicit) {
  revealReview = false;
  notice.textContent = '';
  mounted?.destroy();
  mounted = undefined;
  panel.replaceChildren();
  panel.removeAttribute('data-repriced');
  const precision = sample.querySelector('option[value="precision"]');
  precision.disabled = source.value !== 'bnb-usdc';
  if (precision.disabled && sample.value === 'precision') sample.value = 'short';
  const scenario = sample.value;
  const walletOnly = scenario === 'wallet';
  const discount = scenario === 'discount' && document.getElementById('total').textContent === '18.01 USDC';
  document.getElementById('total').textContent = discount ? '18.01 USDC' : '25.01 USDC';
  const reviewId = 'sample-review-' + ++version;
  const initial = walletOnly
    ? { accountId, payer, reviewId, decimals: 6, amount: '25010000', expiresAt: Date.now() + 30000, asset: base.asset, network: 'eip155:8453' }
    : readOrder(reviewId, false, discount);
  document.getElementById('order').textContent = walletOnly ? 'Wallet target' : 'Order total';
  const sourceNote = document.getElementById('source-note');
  const kind = source.value, from = networks.get(kind);
  if (kind === 'skip') {
    sourceNote.hidden = true;
    source.disabled = !initial;
    refresh.disabled = true;
    notice.textContent = !initial ? (scenario === 'pending' ? 'Payment pending. Wait for merchant confirmation.' :
      'This order is already paid.') : 'Funding skipped. Select an input to review a market.';
    return;
  }
  if (!from) {
    notice.textContent = 'Select a listed funding source and refresh terms.';
    sourceNote.hidden = true;
    return;
  }
  sourceNote.hidden = !initial;
  const bnbNote = scenario === 'short-source' ? 'Only 7.999999999999999999 Binance-Peg USDC available.' :
    scenario === 'precision' ? 'Binance-Peg USDC requires 18 decimals on BNB Smart Chain.' :
    '8 of 9 Binance-Peg USDC · 18 decimals. Reserve 0.002 of ' + (scenario === 'gas' ? '0' : '0.003') + ' BNB.';
  const note = from === bnb ? bnbNote :
    source.value === 'base-eth' ? 'Input 0.009 ETH. Reserve ETH for swap and payment fees.' :
    (source.value === 'optimism-usdc' ? 'OP Mainnet is Optimism. ' : '') +
    'Input 8 native USDC. ' + (from.gas ? 'USDC.e is excluded. ' : '') +
    'Test reserve ' + (from.reserve ?? '0.002 ETH') + '.';
  sourceNote.textContent = note;
  source.disabled = !initial;
  refresh.disabled = !initial;
  if (!initial) {
    notice.textContent = sample.value === 'pending' ? 'Payment pending. Wait for the merchant to confirm the existing attempt.' :
      sample.value === 'paid' ? 'This sample order is already paid. No funding is needed.' :
      'Unable to verify this order. Try another sample.';
    return;
  }
  function beforeBalance() {
    if (scenario !== 'discount' || discount || initial.amount === '18010000') return;
    initial.amount = '18010000';
    document.getElementById('total').textContent = '18.01 USDC';
    notice.textContent = 'Your total fell to 18.01 USDC. Refresh terms and check your balance again.';
    panel.dataset.repriced = 'true';
    panel.querySelector('button').disabled = true;
    refresh.focus({ preventScroll: true });
  }
  const selected = { provider: fixture(from, true, beforeBalance) };
  const store = { getProviders: () => [selected], subscribe() { return () => {}; } };
  // Replace the entire estimate when switching networks. These fixed numbers
  // are test fixtures and cannot estimate real costs or minimum receipts.
  const network = 'eip155:' + Number(from.chain);
  const expiresAt = initial.expiresAt;
  const gasExpiry = sample.value === 'expired' ? Date.now() - 1 : expiresAt;
  const estimate = {
    kind, network, payer, accountId, reviewId,
    asset: from === base ? '0x' + '0'.repeat(40) : from.asset,
    decimals: from === base || from === bnb ? 18 : 6,
    amount: from === base ? '9000000000000000' : from === bnb ? '8000000000000000000' : '8000000',
    expiresAt: from.gas ? expiresAt : gasExpiry,
    ...(from.gas
      ? { gas: { network, symbol: from.gas, payer, accountId, reviewId, decimals: 18, units: from.units, expiresAt: gasExpiry } }
      : { reserveWei: '2000000000000000' })
  };
  // Simulate an unchanged reserve from a previous network.
  if (sample.value === 'mismatch') {
    if (from.gas) estimate.reserveWei = '2000000000000000';
    else estimate.gas = { network: 'eip155:137', symbol: 'POL', payer, units: '600000000000000000', expiresAt };
  }
  const wallet = { store, selected, payer, accountId, baseRpc: fixture(base, false, beforeBalance),
    source: estimate, isCurrent: () => currentCheckout(scenario, kind,
      discount ? '18.01 USDC' : '25.01 USDC', walletOnly ? 'Wallet target' : 'Order total', note) };
  notice.textContent = sample.value === 'wrong' ? 'The simulated wallet is on ' +
    (from === bnb ? 'Ethereum' : 'BNB Smart Chain') + '. Choose a matching network before checking.' :
    sample.value === 'precision' ? 'The simulated BNB token reports six decimals. Only 18 are supported.' :
    sample.value === 'account' ? 'The payer switches accounts during the check. Return to the original account before trying again.' :
    sample.value === 'changed' ? 'The amount changes during the balance check. Ask the merchant for an updated invoice.' :
    explicit ? 'Terms refreshed. Check the sample balances again.' : '';
  let reads = 0;
  mounted = walletOnly ? mountMipdFunding(panel, { ...wallet, order: initial })
    : mountCoinbaseWallet(panel, initial, signal => signal.aborted ? undefined :
        readOrder(reviewId, sample.value === 'changed' && ++reads % 2 === 0, discount), wallet);
  // The panel removes both buttons on Cancel. Give keyboard users a way to retry.
  panel.querySelector('button:last-child')?.addEventListener('click', () => {
    notice.textContent = 'Review cancelled. Refresh terms to start again.';
    refresh.focus();
  });
  if (!mounted) notice.textContent = sample.value === 'mismatch'
    ? 'A gas estimate from another network was left in place. Choose an open order to replace it.'
    : sample.value === 'expired'
    ? 'The gas estimate expired. Choose an open order to start a fresh check.'
    : 'Unable to verify this source. Refresh terms and try again.';
}
sample.addEventListener('change', () => prepare(false));
source.addEventListener('change', () => prepare(false));
refresh.addEventListener('click', () => prepare(true));
// A late balance result should not take over a new interaction.
for (const type of ['pointerdown', 'keydown', 'focusin', 'wheel', 'touchmove']) {
  window.addEventListener(type, () => { revealReview = false; }, { capture: true, passive: true });
}
panel.addEventListener('click', event => {
  revealReview = event.target === panel.querySelector('button');
  if (revealReview && !['wrong', 'account', 'changed', 'discount', 'precision'].includes(sample.value)) notice.textContent = '';
}, true);
// A cached return can restore form choices without firing a change event.
window.addEventListener('pageshow', event => { if (event.persisted) prepare(false); });
prepare(false);
// Reveal the entire review through Cancel once, without moving focus.
// If it cannot fit, keep the minimum visible and let the user scroll down.
new MutationObserver(() => {
  if (!revealReview || !panel.querySelector('div > a')) return;
  revealReview = false;
  const bounds = panel.getBoundingClientRect();
  if (bounds.bottom <= 0 || bounds.top >= innerHeight) return;
  const extra = Math.ceil(bounds.bottom + 12 - innerHeight);
  const room = Math.floor(minimum.getBoundingClientRect().top - 12);
  const distance = Math.min(extra, room);
  if (distance > 0) window.scrollBy({ top: distance, behavior: 'instant' });
}).observe(panel, { childList: true, subtree: true });
