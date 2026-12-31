import SafeAppsSDK from '@safe-global/safe-apps-sdk';
import {prepare, asUSDC} from './batch.mjs';
import {readSafePayouts} from '../usdc-funding/safe-payouts.mjs';

const el = id => document.getElementById(id);
const inside = window.parent !== window;
el('install').hidden = inside;
let review, request, sdk, timer, deadline = 0, until = 0;
const msg = (id, value) => { el(id).textContent = value; };

function invalidate(note) {
  request?.abort();
  request = undefined;
  clearTimeout(timer);
  el('check').disabled = !inside || !review;
  el('action').hidden = true;
  el('open').removeAttribute('href');
  msg('gap', '—');
  msg('status', note);
}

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
    invalidate(inside ? 'Check the connected Safe on Base when ready.' : 'File reviewed locally. Open inside Safe for a balance check.');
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
  if (!inside || !review) return;
  invalidate('Checking the Safe, network and USDC balance…');
  el('check').disabled = true;
  const controller = request = new AbortController();
  sdk ??= new SafeAppsSDK({allowedDomains:[/^https:\/\/app\.safe\.global$/]});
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
  el('open').href = short ? result.url : 'https://www.bitpont.com/treasury/base/bulk-payments/';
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
window.addEventListener('pagehide', () => { el('batchForm').reset(); });
