// Plan a Base USDC payout batch. No wallet prompts, sends or transaction proposals.
import { markets, fundingOptions } from './funding.mjs';

const base = markets.find(m => m.network === 'eip155:8453');
const limit = 1n << 256n;
// Exact, reviewed source choices for Base payout shortfalls, not live quotes.
const sourceChoices = new Set([
  'base-eth', 'ethereum-usdc', 'solana-usdc', 'arbitrum-usdc', 'optimism-usdc', 'avalanche-usdc', 'polygon-usdc'
]);
const address = v => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v) &&
  !/^0x0{40}$/.test(v) ? v.toLowerCase() : undefined;
const record = v => v && typeof v === 'object' && !Array.isArray(v);
const units = v => typeof v === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(v) &&
  BigInt(v) < limit ? BigInt(v) : undefined;

function transfer(tx, safe) {
  if (!record(tx) || address(tx.to) !== base.asset || tx.value !== '0' ||
      Object.keys(tx).some(k => !['to', 'value', 'data', 'contractMethod', 'contractInputsValues'].includes(k))) return;
  const { data, contractMethod: method, contractInputsValues: values } = tx;
  let recipient, amount;
  if (data != null) {
    if (typeof data !== 'string' ||
        !/^0xa9059cbb0{24}[0-9a-f]{104}$/i.test(data)) return;
    recipient = address('0x' + data.slice(34, 74));
    amount = BigInt('0x' + data.slice(74));
  }
  if (method != null || values != null) {
    if (!record(method) || method.name !== 'transfer' || method.payable !== false ||
        !Array.isArray(method.inputs) || method.inputs.length !== 2 ||
        !record(values) || Object.keys(values).length !== 2) return;
    const [to, value] = method.inputs;
    if (to?.type !== 'address' || value?.type !== 'uint256' || to.name === value.name ||
        ![to, value].every(input => typeof input.name === 'string' &&
          /^[A-Za-z_][A-Za-z0-9_]*$/.test(input.name) && Object.hasOwn(values, input.name))) return;
    // Safe's Custom data view can retain the original form fields.
    // Count one transfer only when both representations agree exactly.
    const decodedRecipient = address(values[to.name]);
    const decodedAmount = units(values[value.name]);
    if (data != null && (recipient !== decodedRecipient || amount !== decodedAmount)) return;
    recipient = decodedRecipient;
    amount = decodedAmount;
  }
  if (recipient && recipient !== safe && recipient !== base.asset && amount) return { recipient, amount };
}

function totals(batch, owner) {
  const safe = address(owner);
  if (!safe || safe === base.asset || batch?.version !== '1.0' || batch.chainId !== '8453' ||
      !Number.isSafeInteger(batch.createdAt) || batch.createdAt <= 0 ||
      address(batch.meta?.createdFromSafeAddress) !== safe || !Array.isArray(batch.transactions) ||
      !batch.transactions.length || batch.transactions.length > 500) return;
  const payouts = [];
  let total = 0n;
  for (const tx of batch.transactions) {
    const payout = transfer(tx, safe);
    if (!payout || total + payout.amount >= limit) return;
    payouts.push(payout);
    total += payout.amount;
  }
  return { count: payouts.length, total, payouts };
}

// Read the same direct USDC transfers used by the balance check, in file order.
// The caller must independently verify the intended Safe and beneficiaries.
export function basePayoutRows(batch, safeAddress) {
  return totals(batch, safeAddress)?.payouts.map(({ recipient, amount }) =>
    ({ recipient, units: amount.toString() }));
}

function samePayouts(before, after) {
  return !!before && before.count === after?.count &&
    before.payouts.every(({ recipient, amount }, i) =>
      recipient === after.payouts[i].recipient && amount === after.payouts[i].amount);
}

function compare(summary, available, source) {
  if (!summary || available === undefined) return { state: 'unsupported' };
  const { count, total } = summary;
  const missing = total > available ? total - available : 0n;
  const result = { state: missing ? 'shortfall' : 'covered', count,
    totalUnits: String(total), missingUnits: String(missing) };
  // Keep the pegged input out of the native USDC payment networks.
  if (missing && source === 'bnb-usdc') {
    return { ...result, label: 'Bridge Binance-Peg USDC from BNB Smart Chain to Base',
      url: 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#bridgeTicket' };
  }
  if (missing && sourceChoices.has(source)) {
    const choice = fundingOptions(base).find(o =>
      (o.from.name + '-' + o.inputSymbol).toLowerCase() === source);
    if (choice) return { ...result, url: choice.url, label: choice.label };
  }
  return result;
}

// For offline planning with an independently checked address and spendable balance.
export function reviewPayouts(batch, { safeAddress, balanceUnits, source } = {}) {
  return compare(totals(batch, safeAddress), units(balanceUnits), source);
}

// For a trusted Safe Apps SDK instance in an existing Safe App. Supply any
// additional USDC earmarked outside this batch, including pending obligations.
export async function readSafePayouts(sdk, batch, options = {}) {
  const { safeAddress, reservedUnits, source, signal } = options;
  const owner = address(safeAddress);
  const summary = totals(batch, owner);
  const reserve = units(reservedUnits);
  if (!summary || reserve === undefined) return { state: 'unsupported' };
  const started = Date.now();
  const tick = performance.now();
  let lastCheck = started;
  let validUntil = started + 15000;
  let timer;
  const unavailable = { state: 'unavailable' };
  function stop() {
    const now = Date.now();
    // A delayed timer and a clock correction must not extend either deadline.
    const elapsed = performance.now() - tick;
    const remaining = Math.floor(Math.min(validUntil - now, validUntil - started - elapsed));
    if (signal?.aborted || now < lastCheck || elapsed < 0 || !(remaining > 0)) throw Error('Refresh Safe review');
    lastCheck = now;
    return now + remaining;
  }
  async function checkSafe() {
    stop();
    const info = await sdk.safe.getInfo();
    stop();
    if (info?.chainId !== 8453 || address(info.safeAddress) !== owner) throw Error('Safe changed');
    const chain = await sdk.safe.getChainInfo();
    stop();
    if (chain?.chainId !== '8453') throw Error('Network changed');
  }
  async function read() {
    await checkSafe();
    const block = await sdk.eth.getBlockByNumber(['latest', false]);
    stop();
    // Safe's RPC host passes hex quantities. The SDK also types numeric block fields.
    function quantity(v) {
      if (typeof v === 'string' && /^0x[1-9a-f][0-9a-f]{0,12}$/i.test(v)) v = Number(v);
      return Number.isSafeInteger(v) && v > 0 ? v : undefined;
    }
    const height = quantity(block?.number);
    const time = quantity(block?.timestamp) * 1000;
    if (!height) return unavailable;
    if (!Number.isSafeInteger(time) || time > lastCheck + 5000) return unavailable;
    validUntil = Math.min(validUntil, time + 30000);
    stop();
    const data = '0x70a08231' + owner.slice(2).padStart(64, '0');
    const balance = await sdk.eth.call([{ to: base.asset, data }, '0x' + height.toString(16)]);
    if (typeof balance !== 'string' || !/^0x[0-9a-f]{64}$/i.test(balance)) return unavailable;
    await checkSafe();
    stop();
    const available = BigInt(balance) - reserve;
    if (available < 0n) return unavailable;
    return compare(summary, available, source);
  }
  let cancel;
  const timeout = new Promise(resolve => {
    cancel = () => resolve(unavailable);
    timer = setTimeout(cancel, 15000);
    signal?.addEventListener('abort', cancel, { once: true });
  });
  try {
    const result = await Promise.race([read(), timeout]);
    if (result === unavailable || options.signal !== signal || options.source !== source ||
        address(options.safeAddress) !== owner || options.reservedUnits !== reservedUnits) return unavailable;
    // Equal totals can hide a changed beneficiary or a redistribution between payouts.
    if (!samePayouts(summary, totals(batch, owner))) return unavailable;
    return { ...result, validUntil: stop() };
  } catch {
    return unavailable;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

// Optional browser view. The host owns the check button, batch and source picker.
export function mountSafePayoutReview(root, sdk) {
  const doc = root.ownerDocument;
  const lifetime = new AbortController();
  const activations = ['click', 'auxclick', 'contextmenu', 'dragstart'];
  // Some themes copy the whole review into a second mobile summary.
  // Track only this mount's links, including copies outside the original root.
  const tree = root.getRootNode?.();
  const scope = tree?.host ? tree : doc;
  const marker = 'data-bitpont-safe-review';
  const id = Math.random().toString(36).slice(2);
  const selector = 'a[' + marker + '="' + id + '"]';
  let active, timer, currentLink;

  function invalidate() {
    if (lifetime.signal.aborted) return;
    clearTimeout(timer);
    root.replaceChildren();
    if (currentLink) {
      for (const copy of scope.querySelectorAll?.(selector) ?? []) copy.removeAttribute('href');
      currentLink = undefined;
    }
    active?.abort();
    active = undefined;
  }

  async function check(batch, options = {}) {
    invalidate();
    if (lifetime.signal.aborted || doc.hidden || options.signal?.aborted) return;
    const controller = active = new AbortController();
    const { safeAddress, source, reservedUnits, signal } = options;
    signal?.addEventListener('abort', invalidate, { once: true, signal: controller.signal });
    const payouts = totals(batch, safeAddress);
    root.textContent = 'Checking Base USDC…';
    const result = await readSafePayouts(sdk, batch, { safeAddress, source, reservedUnits, signal: controller.signal });
    if (controller !== active) return;

    function unchanged() {
      return !doc.hidden && options.signal === signal && options.safeAddress === safeAddress &&
        options.source === source && options.reservedUnits === reservedUnits &&
        samePayouts(payouts, totals(batch, safeAddress));
    }
    if (!result.validUntil) {
      root.textContent = 'Could not verify this payout. Check the batch, Safe and balance again.';
      return;
    }
    const now = Date.now();
    const remaining = result.validUntil - now;
    const end = performance.now() + remaining;
    if (!unchanged() || !(remaining > 0)) return invalidate();
    timer = setTimeout(invalidate, remaining);
    if (result.state === 'covered') {
      root.textContent = 'Base USDC covers this batch. Review the payout separately.';
      return;
    }
    const digits = result.missingUnits.padStart(7, '0');
    const gap = digits.slice(0, -6) + ('.' + digits.slice(-6)).replace(/\.?0+$/, '');
    const summary = gap + ' USDC needed on Base.';
    root.textContent = summary;
    const amount = root.firstChild;
    if (!result.url) return;

    const note = doc.createElement('p');
    const recipient = source === 'base-eth'
      ? 'Swap only if the connected wallet is the destination Safe.'
      : 'Check the receiving address on Base against the destination Safe.';
    const checks = source === 'bnb-usdc'
      ? ' Confirm delivery to this Safe contract. Check your Binance-Peg USDC balance on chain 56 ' +
        '(18 decimals). This differs from native Circle USDC. Keep BNB for approvals and gas. ' +
        'Check that the minimum received after costs in a fresh quote covers the gap.'
      : ' Check gas, fees and minimum received.';
    const guidance = recipient + checks + ' Bitpont may earn fees. ' +
      'Confirm the Base credit before approving the payout separately.';
    note.textContent = guidance;
    const link = doc.createElement('a');
    link.textContent = result.label;
    // Keep both networks and the receiving address in view on phones.
    const market = result.url.replace(/#bridgeTicket$/, '#sourceToken');
    link.href = market;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    function visible(node) {
      return !node.hidden && !node.closest?.('[hidden], [inert], [aria-hidden="true"]') &&
        node.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false;
    }
    function guard(event) {
      const wall = Date.now();
      const nodes = root.childNodes;
      if (controller !== active || !root.isConnected || nodes.length !== 3 ||
          nodes[0] !== amount || nodes[1] !== note || nodes[2] !== link ||
          amount.textContent !== summary || note.textContent !== guidance ||
          link.textContent !== result.label || !visible(note) || !visible(link) ||
          link.hasAttribute?.('ping') || link.hasAttribute?.('download') ||
          link.href !== market || link.target !== '_blank' ||
          link.rel !== 'noopener noreferrer' || !unchanged() || wall < now ||
          wall >= result.validUntil || performance.now() >= end) {
        event.preventDefault();
        if (controller === active) invalidate();
        return;
      }
      // Inspecting a link or cancelling a click must not consume a fresh review.
      if ((event.type === 'click' && event.button === 0) || (event.type === 'auxclick' && event.button === 1)) {
        setTimeout(() => { if (!event.defaultPrevented && controller === active) invalidate(); }, 0);
      }
    }
    link.setAttribute?.(marker, id);
    currentLink = link;
    for (const type of activations) link.addEventListener(type, guard);
    root.append(note, link);
  }

  // Cloned anchors retain their URL but lose the review listener.
  function rejectReplacement(event) {
    const link = event.target.closest?.('a');
    if (link && link !== currentLink) {
      event.preventDefault();
      invalidate();
    }
  }
  function rejectSummaryCopy(event) {
    const copy = event.target.closest?.(selector);
    if (copy && copy !== currentLink) {
      event.preventDefault();
      copy.removeAttribute('href');
    }
  }
  const events = { signal: lifetime.signal };
  for (const type of activations) scope.addEventListener(type, rejectSummaryCopy, { ...events, capture: true });
  for (const type of activations) root.addEventListener(type, rejectReplacement, { ...events, capture: true });
  doc.addEventListener('visibilitychange', invalidate, events);
  doc.addEventListener('freeze', invalidate, events);
  doc.defaultView.addEventListener('pagehide', invalidate, events);
  invalidate();
  return { check, invalidate, destroy() { invalidate(); lifetime.abort(); } };
}
