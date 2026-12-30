import { sources } from './funding.mjs';

const networks = {
  ethereum: 'Ethereum', arbitrum: 'Arbitrum One', optimism: 'OP Mainnet',
  polygon: 'Polygon PoS', solana: 'Solana', avalanche: 'Avalanche C-Chain'
};
const activations = ['click', 'auxclick', 'contextmenu', 'dragstart'];
const retry = 'Check the current invoice and balances again.';

// A sticky summary can copy a link without its invoice checks. DOM copies keep
// the attribute but lose the JS property. No invoice or wallet ID is needed.
const marker = 'data-bitpont-btcpay-market';
const selector = 'a[' + marker + ']';
const original = Symbol.for('bitpont.btcpay.original');
const watched = new WeakSet();

function rejectCopy(event) {
  const link = event.target.closest?.(selector);
  if (link && !link[original]) {
    event.preventDefault();
    link.removeAttribute('href');
  }
}

function watch(scope) {
  // A cached fragment may return after destroy. Keep only a stateless listener
  // per event and tree, with no reference to a checkout, review or account.
  if (watched.has(scope)) return;
  watched.add(scope);
  for (const type of activations) scope.addEventListener(type, rejectCopy, true);
}

function retireCopies(scope) {
  for (const link of scope.querySelectorAll?.(selector) ?? []) {
    if (!link[original]) link.removeAttribute('href');
  }
}

function gap(units) {
  if (typeof units !== 'string' || !/^[1-9][0-9]{0,77}$/.test(units) || BigInt(units) >= 2n ** 256n) return;
  const digits = units.padStart(7, '0');
  return digits.slice(0, -6) + ('.' + digits.slice(-6)).replace(/\.?0+$/, '');
}

// Mount in a dedicated container. The host supplies a fresh, session-bound
// server review and must clear on any account, invoice or balance change.
export function mountInvoiceFunding(root, review) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const make = (tag, text) => Object.assign(doc.createElement(tag), { textContent: text });
  const label = make('label', 'Fund from');
  const picker = make('select', '');
  label.append(picker);
  picker.append(Object.assign(make('option', 'Choose a source'), { value: '' }));
  const options = new Map();
  for (const source of sources) {
    const name = source.network === 'base' ? 'ETH on Base' :
      source.id === 'bnb-usdc' ? 'Binance-Peg USDC on BNB' : 'USDC on ' + networks[source.network];
    const option = Object.assign(make('option', name), { value: source.id });
    picker.append(option);
    options.set(option, { source, name });
  }
  const check = make('button', 'Check funding');
  check.type = 'button';
  const status = make('p', '');
  status.setAttribute('role', 'status');
  const action = make('div', '');
  root.replaceChildren(label, check, status, action);

  let active, destroyed = false;
  function reset(text = 'Choose a source or check the invoice first.', opening = false) {
    const previous = active;
    active = undefined;
    win.clearTimeout(previous?.timer);
    action.replaceChildren();
    if (previous?.link) {
      // The browser still needs the detached URL for a valid click or middle click.
      delete previous.link[original];
      if (!opening) previous.link.removeAttribute?.('href');
      retireCopies(previous.scope);
      if (previous.scope !== doc) retireCopies(doc);
    }
    status.textContent = text;
    check.disabled = false;
    previous?.controller.abort();
  }
  function clear() {
    picker.selectedIndex = 0;
    reset();
  }
  function visible(node) {
    return !node.hidden && !node.closest?.('[hidden], [inert], [aria-hidden="true"]') &&
      node.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false;
  }
  function originalPicker() {
    // A theme may keep our select in the DOM but show a different control.
    return root.isConnected && root.contains(label) && label.contains(picker) &&
      root.querySelectorAll('select').length === 1 && picker.form === form &&
      !picker.multiple && !picker.disabled && !picker.matches?.(':disabled') && visible(picker);
  }
  function selected() {
    const option = picker.options[picker.selectedIndex];
    const entry = options.get(option);
    if (entry && option.value === entry.source.id && option.textContent === entry.name &&
        (!option.label || option.label === entry.name) && !option.disabled && !option.hidden &&
        !option.matches?.(':disabled')) return entry.source;
  }

  async function load() {
    if (destroyed || doc.hidden || check.disabled) return;
    if (!originalPicker()) return reset(retry);
    const source = selected();
    reset('Checking invoice and balances…');
    if (!source && picker.selectedIndex !== 0) return clear();
    const request = { controller: new AbortController() };
    active = request;
    check.disabled = true;
    const start = win.Date.now();
    const mono = win.performance.now();
    const age = () => Math.max(0, win.Date.now() - start, win.performance.now() - mono);
    const current = () => active === request && !destroyed && !doc.hidden &&
      originalPicker() && selected() === source && root.contains(check) && root.contains(status) && root.contains(action);
    const invalidate = () => { if (active === request) reset(retry); };
    request.timer = win.setTimeout(invalidate, 15000);
    try {
      const { result, checkedAt } = await review(source?.id, request.controller.signal);
      if (!current() || age() >= 15000) return invalidate();
      win.clearTimeout(request.timer);
      check.disabled = false;
      if (result.state === 'unsupported') return reset('No eligible open invoice. Return to the merchant.');
      if (result.state === 'balance-unknown') return reset('Base balance unavailable. Check again.');
      if (result.state === 'check-source') return reset('Check the selected asset, available balance and gas.');

      // Subtract the entire round trip from the server's remaining lifetime.
      // Neither clock correction nor a delayed timer can extend the review.
      if (!Number.isSafeInteger(checkedAt) || checkedAt < 0 ||
          !Number.isSafeInteger(result.validUntil)) return invalidate();
      const ttl = Math.min(30000, result.validUntil - checkedAt);
      if (!(age() < ttl)) return invalidate();
      request.timer = win.setTimeout(invalidate, ttl - age());
      if (result.state === 'covered') {
        status.textContent = 'USDC balance covers this invoice. Confirm gas and pay separately.';
        return;
      }
      const amount = gap(result.missingUnits);
      if (result.state !== 'shortfall' || !amount) return invalidate();
      const summary = amount + ' USDC needed on Base.';
      status.textContent = summary + (source ? '' : ' Choose a source and check again.');
      if (!source) return;
      if (source.url !== result.url || source.label !== result.label) return invalidate();

      // The form starts at the source token, keeping the receiving field visible.
      const url = source.url.replace(/#bridgeTicket$/, '#sourceToken');
      const title = source.label + ' ↗';
      const link = make('a', title);
      link.href = url;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      const recipient = source.network === 'base' ? 'Check the connected wallet on Base.' :
        'Check your own Base receiving address.';
      const assetNote = source.network === 'avalanche'
        ? ' Only native USDC is supported. Exclude USDC.e. Keep AVAX for gas and any extra bridge charge.'
        : source.id === 'bnb-usdc'
          ? ' Use the 18-decimal Binance-Peg token on BNB Smart Chain. Confirm native USDC on Base. Keep BNB for approvals and gas. Check any extra bridge charge.'
          : '';
      const message = recipient + assetNote + ' Replace any preset amount. Bitpont can earn fees. ' +
        'Check gas and the minimum received after costs. Confirm wallet credit. Pay separately.';
      const note = make('p', message);
      link.setAttribute(marker, '');
      link[original] = true;
      request.scope = root.getRootNode?.() ?? doc;
      watch(doc);
      if (request.scope !== doc) watch(request.scope);
      request.link = link;
      action.append(link, note);

      // A detached link may still receive a queued activation.
      function guard(event) {
        if (!current() || !(age() < ttl) || !action.contains(link) || !action.contains(note) ||
            status.textContent !== summary || note.textContent !== message || link.textContent !== title ||
            link.href !== url || link.target !== '_blank' || link.rel !== 'noopener noreferrer' ||
            link.hasAttribute('download') || link.hasAttribute('ping') ||
            check.disabled || check.matches?.(':disabled') || !visible(link) || !visible(note) || !visible(status)) {
          event.preventDefault();
          invalidate();
          return;
        }
        // A right-button release after a context menu does not open the market.
        if (event.defaultPrevented) return;
        if (event.type === 'click' || (event.type === 'auxclick' && event.button === 1)) {
          reset('Recheck your wallet balance and invoice before paying.', true);
        }
      }
      for (const type of activations) link.addEventListener(type, guard);
    } catch {
      if (active === request) reset('Check unavailable. Try again.');
    }
  }

  function rejectReplacement(event) {
    const link = event.target.closest?.('a');
    if (link && link !== active?.link) {
      event.preventDefault();
      reset(retry);
    }
  }
  const change = () => reset('Check this selection against a fresh invoice.');
  const otherControl = event => { if (event.target !== picker) reset(retry); };
  const visibility = () => { if (doc.hidden) clear(); };
  const form = picker.form;
  const events = [
    [picker, 'change', change], [picker, 'input', change], [check, 'click', load],
    [root, 'input', otherControl], [root, 'change', otherControl],
    [win, 'pageshow', clear], [win, 'pagehide', clear],
    [doc, 'visibilitychange', visibility], [doc, 'freeze', clear],
    ...activations.map(type => [root, type, rejectReplacement])
  ];
  if (form) events.push([form, 'reset', clear], [form, 'submit', clear]);
  for (const [node, type, fn] of events) node.addEventListener(type, fn, true);
  clear();
  return {
    clear,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const [node, type, fn] of events) node.removeEventListener(type, fn, true);
      clear();
      root.replaceChildren();
    }
  };
}
