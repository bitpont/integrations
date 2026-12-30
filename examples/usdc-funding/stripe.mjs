import { fundingOptions, markets } from './funding.mjs';

const lifetime = 30_000;
const networks = markets.filter(m => ['Base', 'Solana'].includes(m.name));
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
  const expiresAt = Math.min(started + lifetime, order.expiresAt, current.expiresAt);
  return now >= started && expiresAt > now ? { revision: order.revision, expiresAt } : null;
}

// Browser only. Use a separate, merchant-owned container next to the Element.
// Call the returned function before confirmation, order changes and teardown.
export function mountStripeFunding(root, paymentElement, revision, readWindow) {
  const doc = root.ownerDocument;
  const make = (tag, text) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  let closed = false, controller, timer, select;
  root.replaceChildren();

  function clear() {
    clearTimeout(timer);
    controller?.abort();
    controller = undefined;
    select = undefined;
    root.replaceChildren();
  }

  function change(event) {
    if (closed) return;
    clear();
    if (!validRevision(revision) || event?.elementType !== 'payment' ||
        event.value?.type !== 'crypto' || event.complete !== true || event.collapsed) return;
    const label = make('label', 'Need USDC? Choose your intended network ');
    const choice = make('select', '');
    select = choice;
    for (const name of ['', ...networks.map(m => m.name)]) {
      const option = make('option', name || 'Choose a network');
      option.value = name;
      choice.append(option);
    }
    const result = make('div', '');
    result.setAttribute('role', 'status');
    label.append(choice);
    root.replaceChildren(label, result);

    choice.addEventListener('change', async () => {
      if (closed || select !== choice) return;
      clearTimeout(timer);
      controller?.abort();
      result.replaceChildren();
      const market = networks.find(m => m.name === choice.value);
      if (!market) return;
      controller = new AbortController();
      const { signal } = controller;
      const started = Date.now();
      result.replaceChildren(make('p', 'Checking checkout availability…'));
      const unavailable = () => {
        if (signal.aborted) return;
        controller.abort();
        choice.value = '';
        result.replaceChildren(make('p', 'Funding links unavailable. You can continue with Stripe.'));
      };
      timer = setTimeout(unavailable, lifetime);
      let snapshot;
      try {
        snapshot = await readWindow(signal);
      } catch {
        // Checkout remains usable when the optional review fails.
      }
      if (signal.aborted) return;
      clearTimeout(timer);
      const received = Date.now();
      const offered = snapshot?.expiresAt;
      const until = Number.isSafeInteger(offered) && offered <= received + lifetime
        ? Math.min(offered, started + lifetime) : 0;
      const fresh = () => !signal.aborted && snapshot?.revision === revision &&
        started <= Date.now() && Date.now() < until;
      if (!fresh()) return unavailable();
      const expire = () => {
        if (signal.aborted) return;
        controller.abort();
        choice.value = '';
        result.replaceChildren();
      };
      timer = setTimeout(expire, until - Date.now());
      result.replaceChildren(make('p', 'Check USDC, network availability and the amount with Stripe before moving funds. ' +
        'Bitpont opens in a new tab. Bitpont may earn a fee. Check gas, timing, your receiving wallet and minimum received. ' +
        'Funding your wallet does not pay this order.'));
      for (const item of fundingOptions(market)) {
        if (!networks.includes(item.from)) continue;
        const link = make('a', item.label);
        link.href = item.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        const guard = event => {
          if (!fresh()) {
            event.preventDefault();
            expire();
          }
        };
        link.addEventListener('click', guard);
        link.addEventListener('auxclick', guard);
        const row = make('p', '');
        row.append(link);
        result.append(row);
      }
    });
  }

  function dispose() {
    if (closed) return;
    closed = true;
    clear();
    paymentElement.off('change', change);
    doc.defaultView?.removeEventListener('pagehide', dispose);
  }

  paymentElement.on('change', change);
  doc.defaultView?.addEventListener('pagehide', dispose);
  return dispose;
}
