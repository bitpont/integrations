import { fundingOptions, markets } from './funding.mjs';

const lifetime = 30_000;
const mounts = new WeakMap();
const activations = ['click', 'auxclick', 'contextmenu', 'dragstart'];

// A checkout theme may clone a summary outside the panel. cloneNode copies
// attributes, but not the original's JS property or its invoice checks.
const marker = 'data-bitpont-stripe-market';
const selector = 'a[' + marker + ']';
const original = Symbol.for('bitpont.stripe.original');
const watched = new WeakSet();

function rejectCopy(event) {
  const link = event.target.closest?.(selector);
  if (link && !link[original]) {
    event.preventDefault();
    link.removeAttribute('href');
  }
}

function watch(scope) {
  // A theme can restore a cached fragment after disposal. Keep only stateless
  // listeners per tree, without retaining a form, shopper or order.
  if (watched.has(scope)) return;
  watched.add(scope);
  for (const type of activations) scope.addEventListener(type, rejectCopy, true);
}

function retireCopies(scope) {
  for (const link of scope.querySelectorAll?.(selector) ?? []) {
    if (!link[original]) link.removeAttribute('href');
  }
}

function visible(node) {
  return !node.hidden && !node.closest?.('[hidden], [inert], [aria-hidden="true"]') &&
    node.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false;
}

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
  return mount(root, paymentElement, revision, readWindow, isCurrent);
}

// Separate entry point so the offline example cannot accidentally import an
// older adapter that ignores the preview callback and renders outbound links.
export function mountStripeFundingPreview(root, paymentElement, revision, readWindow, isCurrent, preview) {
  if (typeof preview !== 'function') throw new TypeError('A local preview callback is required.');
  return mount(root, paymentElement, revision, readWindow, isCurrent, preview);
}

function mount(root, paymentElement, revision, readWindow, isCurrent, preview) {
  mounts.get(root)?.();
  mounts.set(root, dispose);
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
    const options = new Map();
    for (const name of ['', ...networks.map(m => m.name)]) {
      const option = make('option', name || 'Choose a network');
      option.value = name;
      choice.append(option);
      options.set(name, option);
    }
    const result = make('div', '');
    result.setAttribute('role', 'status');
    label.append(choice);
    root.replaceChildren(label, result);

    const links = new Set();
    let controller, timer, scope;
    function cancel() {
      clearTimeout(timer);
      for (const link of links) {
        delete link[original];
        link.removeAttribute?.('href');
      }
      if (links.size) {
        retireCopies(doc);
        if (scope !== doc) retireCopies(scope);
      }
      links.clear();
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
      if (root.isConnected !== false && root.contains(label) && label.contains(choice) &&
          root.contains(result) && (!root.querySelectorAll || root.querySelectorAll('select').length === 1) &&
          choice.form === form && !choice.multiple && !choice.disabled && !choice.matches?.(':disabled') && visible(choice)) return true;
      dispose();
      return false;
    }

    async function review() {
      cancel();
      if (!attached()) return;
      const market = networks.find(m => m.name === choice.value);
      if (!market) return;
      const option = options.get(market.name);
      const selected = () => choice.value === market.name && choice.contains(option) &&
        (!choice.selectedOptions || choice.selectedOptions[0] === option) && option.value === market.name &&
        option.textContent === market.name && (!option.label || option.label === market.name) &&
        !option.disabled && !option.hidden && !option.matches?.(':disabled');
      if (!selected()) return reset();
      controller = new AbortController();
      const { signal } = controller;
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
      // The offline example renders local previews from the start.
      const opening = preview ? 'This demo previews Bitpont links locally.' : 'Bitpont opens in a new tab.';
      const message = 'Check USDC, network availability and the amount with Stripe before moving funds. ' +
        opening + ' Bitpont may earn a fee. Check gas, timing, your receiving wallet and minimum received. ' +
        'Funding your wallet does not pay this order.';
      const notice = make('p', message);
      result.replaceChildren(notice);
      const current = () => fresh() && attached() && selected() &&
        result.contains(notice) && !notice.childElementCount && notice.textContent === message && visible(notice);
      if (!current()) return expire();
      // A phone can suspend the expiry timer while the shopper is in another tab.
      doc.addEventListener('visibilitychange', () => {
        if (!current()) expire();
      }, { signal });
      timer = setTimeout(expire, remaining());
      scope = root.getRootNode?.() ?? doc;
      watch(doc);
      if (scope !== doc) watch(scope);
      let more, tokenNote;
      const tokenMessage = 'Choose the network that holds your native USDC. Check the token contract first.';
      for (const item of fundingOptions(market)) {
        const extra = !networks.includes(item.from);
        if (extra) {
          if (market.name !== 'Base' || item.kind !== 'bridge' || item.inputSymbol !== 'USDC' ||
              !extraBaseSources.includes(item.from.name)) continue;
          if (!more) {
            more = make('details', '');
            more.append(make('summary', 'Bridge USDC to Base from another network'));
            tokenNote = make('p', tokenMessage);
            more.append(tokenNote);
            result.append(more);
          }
        }
        const link = make('a', item.label);
        link.setAttribute(marker, '');
        link[original] = true;
        // Open at the source token so the recipient and Compare routes fit on mobile.
        const url = new URL(item.url);
        if (item.kind === 'bridge') url.hash = 'sourceToken';
        link.href = preview ? '#route' : url.href;
        const href = link.href;
        const target = preview ? '' : '_blank';
        link.target = target;
        link.rel = 'noopener noreferrer';
        const row = make('p', '');
        row.append(link);
        links.add(link);
        const guard = event => {
          if (!current()) {
            event.preventDefault();
            expire();
            return;
          }
          if (!result.contains(row) || !row.contains(link) || link.childElementCount || !visible(link) ||
              link.href !== href || link.target !== target || link.rel !== 'noopener noreferrer' ||
              link.hasAttribute?.('download') || link.hasAttribute?.('ping') || link.textContent !== item.label ||
              (extra && (!more.contains(row) || !more.contains(tokenNote) ||
                tokenNote.childElementCount || tokenNote.textContent !== tokenMessage || !visible(tokenNote)))) {
            event.preventDefault();
            dispose();
            return;
          }
          if (event.defaultPrevented || event.type === 'contextmenu' || event.type === 'dragstart' ||
              (event.type === 'auxclick' && event.button !== 1)) return;
          if (preview) {
            event.preventDefault();
            preview(url.href);
          }
          if (reminder) return;
          reminder = make('p', 'Check your wallet for USDC on ' + market.name +
            ' before trying again. Verify the order is still open and confirm payment separately with Stripe.');
          result.append(reminder);
        };
        for (const type of activations) link.addEventListener(type, guard);
        (extra ? more : result).append(row);
      }
    }

    // A cloned anchor loses its own event listeners. Check ownership on the
    // dedicated container too, including while a merchant check is pending.
    function rejectReplacement(event) {
      const link = event.target.closest?.('a');
      if (link && !links.has(link)) {
        event.preventDefault();
        dispose();
      }
    }
    function otherControl(event) {
      if (event.target !== choice) dispose();
    }
    for (const type of activations) root.addEventListener(type, rejectReplacement, true);
    root.addEventListener('input', otherControl, true);
    root.addEventListener('change', otherControl, true);
    choice.addEventListener('input', cancel);
    choice.addEventListener('change', review);
    form?.addEventListener('reset', reset);
    // Retire this review before the form's payment handler. Never block submit.
    form?.addEventListener('submit', dispose, { capture: true });
    detach = () => {
      for (const type of activations) root.removeEventListener(type, rejectReplacement, true);
      root.removeEventListener('input', otherControl, true);
      root.removeEventListener('change', otherControl, true);
      choice.removeEventListener('input', cancel);
      choice.removeEventListener('change', review);
      form?.removeEventListener('reset', reset);
      form?.removeEventListener('submit', dispose, { capture: true });
      cancel();
      // A late response from an earlier mount must not clear its replacement.
      if (mounts.get(root) === dispose) root.replaceChildren();
    };
  }

  function dispose() {
    if (closed) return;
    closed = true;
    clear();
    if (mounts.get(root) === dispose) mounts.delete(root);
    paymentElement.off('change', change);
    doc.defaultView?.removeEventListener('pagehide', dispose);
  }

  paymentElement.on('change', change);
  if (!closed) doc.defaultView?.addEventListener('pagehide', dispose);
  return dispose;
}
