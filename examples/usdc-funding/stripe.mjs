import { fundingOptions, markets } from './funding.mjs';

const lifetime = 30_000;
const networks = markets.filter(m => ['Base', 'Solana'].includes(m.name));
// These networks can supply native USDC for Base. They are never payment choices.
const extraBaseSources = ['Ethereum', 'Arbitrum', 'Avalanche', 'Polygon', 'Optimism'];
const validRevision = value => typeof value === 'string' && value.trim().length > 0;

function open(invoice, now) {
  return invoice?.status === 'open' && validRevision(invoice.revision) &&
    typeof invoice.intentId === 'string' && /^pi_[a-zA-Z0-9]+$/.test(invoice.intentId) &&
    invoice.currency === 'usd' && Number.isSafeInteger(invoice.amountCents) &&
    invoice.amountCents > 0 && invoice.amountCents <= 1_000_000 &&
    Number.isSafeInteger(invoice.expiresAt) && invoice.expiresAt > now;
}

// Server only. Both reads resolve the authenticated merchant checkout.
// A PaymentIntent can remain payable after the merchant has closed the order.
export async function stripeFundingWindow(stripe, readInvoice) {
  const started = Date.now();
  const order = { ...await readInvoice() };
  if (!open(order, Date.now())) return null;
  const intent = await stripe.paymentIntents.retrieve(order.intentId);
  if (intent?.object !== 'payment_intent' || intent.livemode !== true ||
      intent.id !== order.intentId || intent.currency !== order.currency ||
      intent.amount !== order.amountCents || intent.status !== 'requires_payment_method' ||
      !Array.isArray(intent.payment_method_types) || !intent.payment_method_types.includes('crypto') ||
      intent.payment_method !== null || intent.latest_charge !== null ||
      intent.last_payment_error !== null || intent.next_action !== null ||
      intent.canceled_at !== null || intent.processing !== null ||
      intent.amount_received !== 0 || intent.amount_capturable !== 0) return null;
  const current = await readInvoice();
  const now = Date.now();
  if (!open(current, now) || current.revision !== order.revision ||
      current.intentId !== order.intentId || current.amountCents !== order.amountCents) return null;
  if (now < started || now - started >= lifetime) return null;
  // Only the merchant server can compare its invoice deadlines with its clock.
  const validForMs = Math.min(lifetime, order.expiresAt - now, current.expiresAt - now);
  return validForMs > 0 ? { revision: order.revision, validForMs } : null;
}

// Browser only. Use a separate, merchant-owned container next to the Element.
// Call the returned function before confirmation, order changes and teardown.
export function mountStripeFunding(root, paymentElement, revision, readWindow, isCurrent) {
  const doc = root.ownerDocument;
  const make = (tag, text) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  let closed = false, detach;
  root.replaceChildren();

  function clear() {
    const remove = detach;
    detach = undefined;
    remove?.();
  }

  // A local order update can arrive without a Payment Element event.
  function active() {
    if (closed) return false;
    try {
      if (isCurrent === undefined || isCurrent() === true) return !closed;
    } catch { /* An unavailable checkout cannot authorize a stale offer. */ }
    dispose();
    return false;
  }

  function change(event) {
    if (closed) return;
    clear();
    if (!validRevision(revision) || event?.elementType !== 'payment' ||
        event.value?.type !== 'crypto' || event.complete !== true || event.collapsed || !active()) return;
    const label = make('label', 'Need USDC? Choose your intended network ');
    const choice = make('select', '');
    for (const name of ['', ...networks.map(m => m.name)]) {
      const option = make('option', name || 'Choose a network');
      option.value = name;
      choice.append(option);
    }
    const result = make('div', '');
    result.setAttribute('role', 'status');
    label.append(choice);
    root.replaceChildren(label, result);

    let controller, timer;
    function cancel() {
      clearTimeout(timer);
      controller?.abort();
      controller = undefined;
      result.replaceChildren();
    }

    // A native reset fires on the owning form, without a select change.
    const form = choice.form;
    function reset() {
      choice.value = '';
      cancel();
    }

    // A framework can replace the picker but keep the earlier market links.
    function attached() {
      if (!active()) return false;
      if (root.isConnected !== false && root.contains(choice) && root.contains(result) && choice.form === form &&
          !choice.disabled && !choice.matches?.(':disabled')) return true;
      dispose();
      return false;
    }

    async function review() {
      cancel();
      if (!attached()) return;
      const market = networks.find(m => m.name === choice.value);
      if (!market) return;
      controller = new AbortController();
      const { signal } = controller;
      const selected = () => choice.value === market.name;
      const started = Date.now();
      const monotonicStart = performance.now();
      result.replaceChildren(make('p', 'Checking checkout availability…'));
      const unavailable = () => {
        if (signal.aborted || !attached()) return;
        reset();
        result.append(make('p', 'Funding links unavailable. You can continue with Stripe.'));
      };
      timer = setTimeout(unavailable, lifetime);
      let snapshot;
      try {
        snapshot = await readWindow(signal);
      } catch {
        // Checkout remains usable when the optional review fails.
      }
      if (signal.aborted || !attached()) return;
      if (!selected()) return reset();
      clearTimeout(timer);
      const duration = snapshot?.validForMs;
      if (snapshot?.revision !== revision || !Number.isSafeInteger(duration) ||
          duration <= 0 || duration > lifetime) return unavailable();

      // Charge the entire round trip against the server's remaining time.
      // Wall time accounts for sleep. Monotonic time guards against clock changes.
      const remaining = () => {
        const wall = Date.now() - started;
        const elapsed = performance.now() - monotonicStart;
        return wall < 0 || elapsed < 0 ? 0 : duration - Math.max(wall, elapsed);
      };
      const fresh = () => !signal.aborted && remaining() > 0;
      if (!fresh()) return unavailable();
      // The shopper may spend longer in a new tab than the links are valid.
      // Keep only local guidance on return, never a claim about a transfer.
      let reminder;
      const expire = () => {
        if (signal.aborted || !attached()) return;
        const keepReminder = reminder && selected();
        reset();
        if (keepReminder) result.append(reminder);
      };
      // A phone can suspend the expiry timer while the shopper is in another tab.
      // Recheck local state on return without fetching another checkout window.
      const current = () => fresh() && attached() && selected();
      doc.addEventListener('visibilitychange', () => {
        if (!current()) expire();
      }, { signal });
      timer = setTimeout(expire, remaining());
      result.replaceChildren(make('p', 'Check USDC, network availability and the amount with Stripe before moving funds. ' +
        'Bitpont opens in a new tab. Bitpont may earn a fee. Check gas, timing, your receiving wallet and minimum received. ' +
        'Funding your wallet does not pay this order.'));
      let more;
      for (const item of fundingOptions(market)) {
        const extra = !networks.includes(item.from);
        if (extra) {
          if (market.name !== 'Base' || item.kind !== 'bridge' || item.inputSymbol !== 'USDC' ||
              !extraBaseSources.includes(item.from.name)) continue;
          if (!more) {
            more = make('details', '');
            more.append(make('summary', 'Bridge USDC to Base from another network'));
            more.append(make('p', 'Choose the network that holds your native USDC. Check the token contract first.'));
            result.append(more);
          }
        }
        const link = make('a', item.label);
        // Open at the source token so the recipient and Compare routes fit on mobile.
        const url = new URL(item.url);
        if (item.kind === 'bridge') url.hash = 'sourceToken';
        link.href = url.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        const guard = event => {
          if (!current()) {
            event.preventDefault();
            expire();
            return;
          }
          if (event.type === 'contextmenu') return;
          if (reminder || event.defaultPrevented || (event.type === 'auxclick' && event.button !== 1)) return;
          reminder = make('p', 'Check your wallet for USDC on ' + market.name +
            ' before trying again. Verify the order is still open and confirm payment separately with Stripe.');
          result.append(reminder);
        };
        link.addEventListener('click', guard);
        link.addEventListener('auxclick', guard);
        link.addEventListener('contextmenu', guard);
        const row = make('p', '');
        row.append(link);
        (extra ? more : result).append(row);
      }
    }

    choice.addEventListener('input', cancel);
    choice.addEventListener('change', review);
    form?.addEventListener('reset', reset);
    // Retire this review before the form's payment handler. Never block submit.
    form?.addEventListener('submit', dispose, { capture: true });
    detach = () => {
      choice.removeEventListener('input', cancel);
      choice.removeEventListener('change', review);
      form?.removeEventListener('reset', reset);
      form?.removeEventListener('submit', dispose, { capture: true });
      cancel();
      // A late response from an earlier mount must not clear its replacement.
      if (root.contains(label) || root.contains(result)) root.replaceChildren();
    };
  }

  function dispose() {
    if (closed) return;
    closed = true;
    clear();
    paymentElement.off('change', change);
    doc.defaultView?.removeEventListener('pagehide', dispose);
  }

  paymentElement.on('change', change);
  if (!closed) doc.defaultView?.addEventListener('pagehide', dispose);
  return dispose;
}
