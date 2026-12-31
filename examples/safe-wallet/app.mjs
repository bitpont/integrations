import SafeAppsSDK from '@safe-global/safe-apps-sdk';
import {prepare, asUSDC, selectedSafe, bitpontUrl} from './batch.mjs';
import {readSafePayouts} from '../usdc-funding/safe-payouts.mjs';

const el = id => document.getElementById(id);
const inside = window.parent !== window;
el('install').hidden = inside;
el('connection').hidden = !inside;
el('local').hidden = location.hostname !== 'localhost';
el('appUrl').textContent = location.origin + location.pathname;
const sdk = inside ? new SafeAppsSDK({allowedDomains:[/^https:\/\/app\.safe\.global$/]}) : undefined;
let review, request, connected, timer, deadline = 0, until = 0;
const msg = (id, value) => { el(id).textContent = value; };

function matches() {
  return Boolean(connected && review && connected === review.owner);
}

function readyMessage() {
  if (!inside) return 'File reviewed locally. Open inside Safe for a balance check.';
  if (!connected) return 'Connect a Safe on Base to check its balance.';
  return matches() ? 'Check the connected Safe on Base when ready.' :
    'The selected Safe differs from the expected address. Confirm the account before proceeding.';
}

function invalidate(note) {
  request?.abort();
  request = undefined;
  clearTimeout(timer);
  el('check').disabled = !matches();
  el('action').hidden = true;
  el('open').removeAttribute('href');
  msg('gap', '—');
  msg('status', note);
}

// Never infer the expected payout account from the host or a query parameter.
let session = 0;
async function connect() {
  if (!sdk) return;
  const id = ++session;
  connected = undefined;
  invalidate(review ? readyMessage() : 'Review your payment file to begin.');
  el('retry').hidden = true;
  msg('connectionState', 'Detecting Safe…');
  msg('detected', '');
  msg('connectionHint', 'Reading the selected Safe and network.');
  let timeout;
  try {
    const info = await Promise.race([
      sdk.safe.getInfo(),
      new Promise(resolve => { timeout = setTimeout(resolve, 8000); }),
    ]);
    if (session !== id) return;
    connected = selectedSafe(info);
    if (!connected) throw Error();
    msg('connectionState', 'Connected to Safe on Base');
    msg('detected', connected);
    msg('connectionHint', 'Enter the expected Safe from your treasury records below. The balance check requires an exact match.');
  } catch {
    if (session !== id) return;
    msg('connectionState', 'Base Safe unavailable');
    msg('connectionHint', 'Select a Safe on Base in Safe Wallet, then check the connection again.');
  } finally {
    clearTimeout(timeout);
    if (session === id) {
      el('retry').hidden = false;
      if (review) invalidate(readyMessage());
    }
  }
}
el('retry').addEventListener('click', connect);
if (inside) connect();

let revision = 0;
function reset() {
  revision++;
  review = undefined;
  invalidate('Review your payment file to begin.');
  el('rows').replaceChildren();
  el('review').hidden = true;
  for (const id of ['amount','kept','count']) msg(id, '—');
  for (const id of ['error','account']) msg(id, '');
}
for (const event of ['input','change','reset']) el('batchForm').addEventListener(event, reset);

el('batchForm').addEventListener('submit', async event => {
  event.preventDefault();
  reset();
  const version = revision;
  const file = el('file').files[0];
  if (!file || file.size > 512 * 1024) return msg('error', 'Choose a CSV or JSON file up to 512 KiB.');
  try {
    const text = await file.text();
    if (version !== revision) return;
    review = prepare(text, el('owner').value, el('reserve').value);
    msg('amount', review.total);
    msg('count', review.rows.length);
    msg('account', review.owner);
    msg('kept', asUSDC(review.reservedUnits) + ' USDC');
    for (const row of review.rows) {
      const tr = el('rows').insertRow();
      tr.insertCell().textContent = row.recipient;
      tr.insertCell().textContent = row.amount;
    }
    el('review').hidden = false;
    invalidate(readyMessage());
  } catch (error) {
    reset();
    msg('error', error instanceof DOMException ? 'Unable to read this file.' : error.message);
  }
});

el('save').addEventListener('click', () => {
  if (!review) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([review.csv], {type:'text/csv'}));
  link.download = 'bitpont-base-usdc.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
});

const expired = 'Balance check expired. Check again before continuing.';
el('check').addEventListener('click', async () => {
  if (!matches()) return;
  invalidate('Checking the Safe, network and USDC balance…');
  el('check').disabled = true;
  const controller = request = new AbortController();
  const result = await readSafePayouts(sdk, review.batch, {
    safeAddress:review.owner, reservedUnits:review.reservedUnits, source:'base-eth', signal:controller.signal
  });
  if (controller.signal.aborted) return;
  if (!['shortfall','covered'].includes(result.state)) {
    return invalidate('Unable to verify this Base Safe. Check the address, network, reserve and connection.');
  }
  const remaining = result.validUntil - Date.now();
  if (remaining <= 0 || remaining > 15000) return invalidate(expired);
  until = result.validUntil;
  deadline = performance.now() + remaining;
  timer = setTimeout(() => invalidate(expired), remaining);
  el('check').disabled = false;
  msg('gap', asUSDC(result.missingUnits) + ' USDC');
  const short = result.state === 'shortfall';
  msg('status', short ? 'Available USDC falls short. Check the minimum received and destination.' :
    'Balance covers the file and reserve. Check gas, fees and pending transfers separately.');
  el('open').href = bitpontUrl(short ? result.url : 'https://www.bitpont.com/treasury/base/bulk-payments/', location.search);
  msg('open', short ? 'Review ETH → USDC on Bitpont ↗' : 'Review mass send on Bitpont ↗');
  msg('hint', short ? 'A swap in a personal wallet does not fund this Safe automatically. Recheck after settlement.' :
    'Download the CSV below, then import it manually. Verify the same Base Safe and all recipients before signing.');
  el('action').hidden = false;
});

for (const event of ['click','auxclick','contextmenu','dragstart']) {
  el('open').addEventListener(event, e => {
    if (Date.now() >= until || performance.now() >= deadline || el('action').hidden) {
      e.preventDefault();
      invalidate(expired);
    }
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && request) invalidate(expired);
});
window.addEventListener('pagehide', () => {
  session++;
  connected = undefined;
  msg('detected', '');
  el('batchForm').reset();
});
window.addEventListener('pageshow', event => { if (event.persisted) connect(); });
