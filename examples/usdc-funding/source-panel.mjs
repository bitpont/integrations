import { markets, parseFundingOrder, reviewGasSource, reviewUsdcSource } from './funding.mjs';

const messages = {
  idle: 'Check the current balances and gas estimate.',
  checking: 'Checking balances and gas…',
  expired: 'The estimate or transfer expired. Refresh the terms before continuing.',
  checkout: 'This review is no longer current. Return to checkout and check the payment status before funding.',
  changed: 'Funding details changed. Check the source, balances and fees again.',
  unsupported: 'Check the account, transfer amount, network and USDC contract.',
  unknown: 'Could not verify balances and gas. Try again.',
  'payment-shortfall': 'The destination wallet needs USDC. Review the transfer first.',
  'check-source': 'Check the funding amount, asset and gas available on the source network.',
  covered: 'The estimated gas is covered. Review and approve any transfer separately.',
  returned: 'Recheck balances and gas before continuing. Opening a market does not confirm a deposit.'
};

function atomicDecimal(value, places) {
  const digits = value.padStart(places + 1, '0');
  return digits.slice(0, -places) + ('.' + digits.slice(-places)).replace(/\.?0+$/, '');
}

// Only used after the inspector has checked the exact asset, amount and gas.
// Keep the input local. A market can open with its own preset amount.
function checkedInput(source) {
  const market = markets.find(m => m.network === source.network);
  if (!market) {
    // The source-only Binance-Peg USDC route uses 18 decimals.
    return source.network === 'eip155:56' && source.decimals === 18
      ? atomicDecimal(source.amount, 18) + ' Binance-Peg USDC on BNB Smart Chain' : undefined;
  }
  const native = source.asset === source.gas.asset;
  const places = native ? (market.native === 'SOL' ? 9 : 18) : 6;
  return atomicDecimal(source.amount, places) + ' ' + (native ? market.native : 'USDC') + ' on ' + market.name;
}

const gasReview = {
  mode: 'gas',
  inspect: reviewGasSource,
  missing: result => atomicDecimal(result.missingWei, 18) + ' ETH needed for estimated gas.',
  output: 'ETH',
  messages,
  check: 'Check balances and gas'
};

const usdcReview = {
  mode: 'usdc',
  inspect: reviewUsdcSource,
  missing: result => atomicDecimal(result.missingUnits, 6) + ' USDC needed for this payment.',
  output: 'USDC',
  messages: {
    ...messages,
    timeout: 'The balance check timed out. Check again or continue without funding.',
    covered: 'The USDC balance covers this amount. Check gas and review a fresh payment request before approving.'
  },
  check: 'Check funding balances'
};

// Wallet Core coin IDs, not EIP-155 chain IDs. Use the network holding the input.
// https://github.com/trustwallet/wallet-core/blob/master/registry.json
const trustCoinIds = new Map([
  ['ethereum', 60], ['base', 8453], ['arbitrum', 10042221],
  ['optimism', 10000070], ['polygon', 966], ['avalanche', 10009000],
  ['evm-56', 20000714] // BNB Smart Chain (smartchain), not Smart Chain Legacy.
]);

// Only called with the static market produced by a successful funding review.
// Never pass a request URI, wallet address, payment amount or host page path.
function browserLink(wallet, market, doc) {
  if (wallet === 'trust') {
    const url = new URL(market);
    const [, action, source] = url.pathname.split('/');
    const coin = trustCoinIds.get(source);
    if (!coin || (action !== 'bridge' && action !== 'swap') ||
        !market.startsWith('https://www.bitpont.com/') || url.search ||
        url.pathname.includes('/solana/')) return;
    return {
      name: 'Trust Wallet',
      href: 'https://link.trustwallet.com/open_url?coin_id=' + coin + '&url=' + encodeURIComponent(market),
      disclosure: 'Trust Wallet receives the source network and market URL.'
    };
  }
  if (wallet === 'metamask' && market.startsWith('https://www.bitpont.com/') &&
      !market.includes('?') && !market.includes('/solana/') && !market.includes('/swap/sol/')) {
    return {
      name: 'MetaMask',
      href: 'https://link.metamask.io/dapp/' + market.slice('https://'.length),
      disclosure: 'MetaMask receives the market path.'
    };
  }
  if (wallet === 'phantom' && market === 'https://www.bitpont.com/swap/sol/usdc/#swap-workspace') {
    const origin = doc.location?.origin;
    if (origin?.startsWith('https://')) return {
      name: 'Phantom',
      href: 'https://phantom.com/ul/browse/' + encodeURIComponent(market) + '?ref=' + encodeURIComponent(origin),
      disclosure: 'Phantom receives the market and this site’s origin.'
    };
  }
}

function visible(node) {
  for (let el = node; el; el = el.parentElement ?? el.getRootNode?.().host) {
    if (el.hidden || el.inert || el.getAttribute?.('aria-hidden') === 'true') return false;
    const css = el.ownerDocument.defaultView.getComputedStyle?.(el);
    if (css && (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse' ||
        css.opacity === '0' || css.contentVisibility === 'hidden')) return false;
  }
  return true;
}

// Mount once per account and order. The host supplies fresh reads on demand.
// Destroy on account, network or order change, and before removing the panel.
export function mountGasReview(root, order, read, options) {
  return mountReview(root, order, read, gasReview, options);
}

export function mountUsdcReview(root, order, read, options) {
  return mountReview(root, order, read, usdcReview, options);
}

function mountReview(root, order, read, config, { mobileWallet, onDestroy, isCurrent } = {}) {
  const terms = { ...order };
  const doc = root.ownerDocument;
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  const check = doc.createElement('button');
  check.type = 'button';
  check.textContent = config.check;
  const review = doc.createElement('div');
  const cancel = doc.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  root.replaceChildren(status, check, review, cancel);

  // Anchor the order at mount, before any reads. Keep the latest mapping
  // from elapsed time to Unix milliseconds so a clock correction or a
  // delayed timer cannot give a balance or gas estimate extra time.
  let lastWall = Date.now();
  let offset = lastWall - performance.now();
  function remaining(until) {
    const now = Date.now();
    if (now < lastWall) return 0;
    lastWall = now;
    const tick = performance.now();
    offset = Math.max(offset, now - tick);
    return until - (offset + tick);
  }

  // The host can withdraw a review while a read is pending or the tab is
  // hidden. Only a deadline tells us that the terms actually expired.
  function reviewWindow(until = terms.expiresAt) {
    let current = isCurrent === undefined;
    try {
      if (!current) current = isCurrent() === true;
    } catch { /* Leave the checkout unconfirmed. */ }
    // Read the clocks after the host callback, including on link activation.
    const left = Number.isSafeInteger(until) ? remaining(until) : 0;
    if (left <= 0) return { left, reason: 'expired' };
    return { left, reason: current ? undefined : 'checkout' };
  }

  // Themes can duplicate the whole panel. A copy has the URL but no listeners.
  // Mark only our own anchors, so independent reviews can share a page.
  const tree = root.getRootNode?.();
  const scope = tree?.host ? tree : doc;
  const marker = 'data-bitpont-review';
  const id = Math.random().toString(36).slice(2);
  const selector = 'a[href][' + marker + '="' + id + '"]';
  const actions = ['click', 'auxclick', 'contextmenu', 'dragstart'];
  const original = new Set();
  function track(link) {
    original.add(link);
    link.setAttribute(marker, id);
  }
  function rejectCopy(event) {
    const link = event.target.closest?.(selector);
    if (!link || original.has(link)) return;
    event.preventDefault();
    link.removeAttribute('href');
    reset('changed');
  }
  for (const type of actions) scope.addEventListener(type, rejectCopy, true);
  let pending, timer, cancelTop, destroyed = false;
  // A payer can Tab to Cancel while balances load. Respect a subsequent
  // scroll or focus change instead of pulling them back to the review.
  cancel.addEventListener('focus', () => {
    if (pending && cancel.matches?.(':focus-visible')) cancelTop = cancel.getBoundingClientRect().top;
  });
  cancel.addEventListener('blur', () => { cancelTop = undefined; });
  function keepCancelVisible() {
    if (cancelTop === undefined || !cancel.matches(':focus-visible')) return false;
    const { left, top, width, height } = cancel.getBoundingClientRect();
    return Math.abs(top - cancelTop) < 1 &&
      scope.elementFromPoint?.(left + width / 2, top + height / 2) === cancel;
  }

  function reset(state = 'idle') {
    if (destroyed) return;
    cancelTop = undefined;
    const previous = pending;
    pending = undefined;
    clearTimeout(timer);
    review.replaceChildren();
    // Disable copies still present after the real actions have been removed.
    if (original.size) {
      for (const copy of scope.querySelectorAll?.(selector) ?? []) copy.removeAttribute('href');
    }
    original.clear();
    status.textContent = config.messages[state];
    previous?.abort();
  }

  function show(result, until, source) {
    const delay = Number.isSafeInteger(until) ? remaining(until) : undefined;
    if (delay !== undefined && delay <= 0) return reset('expired');
    const followCancel = result.state === 'shortfall' && keepCancelVisible();
    status.textContent = config.messages[result.state];
    if (result.state === 'shortfall') {
      const input = checkedInput(source);
      if (!input) return reset('check-source');
      status.textContent = config.missing(result) + ' You checked ' + input +
        '. Replace any preset amount on Bitpont.';
      // Bind the checked input, warnings and exact URLs to this review.
      const checks = [];
      function remember(node) {
        const { textContent, href, target, rel } = node;
        const children = [...node.children];
        checks.push(() => node.textContent === textContent && node.href === href &&
          node.target === target && node.rel === rel && node.children.length === children.length &&
          children.every((child, i) => child === node.children[i]) &&
          !node.matches?.('[aria-label], [aria-labelledby], [aria-disabled="true"], [download], [ping]') &&
          visible(node));
      }
      function intact() {
        if (!root.contains(review) || !root.contains(status)) return false;
        const links = scope.querySelectorAll?.(selector);
        if (links && (links.length !== original.size || [...links].some(a => !original.has(a)))) return false;
        return checks.every(check => check());
      }
      function marketLink(label, href) {
        const link = doc.createElement('a');
        link.textContent = label;
        link.href = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        track(link);
        remember(link);
        function open(event) {
          if (destroyed || !review.contains(link)) return event.preventDefault();
          const { reason } = reviewWindow(until);
          if (reason || !intact()) {
            event.preventDefault();
            reset(reason ?? 'changed');
            return;
          }
          // Inspecting a link must not consume the review. Some browsers
          // send an auxiliary click after opening the context menu.
          if (event.defaultPrevented || event.type === 'contextmenu' || event.type === 'dragstart' ||
              (event.type === 'auxclick' && event.button !== 1)) return;
          reset('returned');
        }
        for (const type of actions) link.addEventListener(type, open);
        return link;
      }
      const link = marketLink(result.label, result.url);
      const note = doc.createElement('p');
      note.textContent = 'Opens Bitpont in a new tab. Check the recipient, minimum ' + config.output +
        ' received, source gas and ';
      const fees = doc.createElement('a');
      fees.href = 'https://www.bitpont.com/fees/';
      fees.rel = link.rel;
      fees.target = link.target;
      fees.textContent = 'fees';
      note.append(fees, '. Funding and payment require separate approvals.');
      track(fees);
      function inspectFees(event) {
        if (destroyed || !review.contains(note)) return event.preventDefault();
        const { reason } = reviewWindow(until);
        if (!intact()) {
          event.preventDefault();
          reset('changed');
        } else if (reason) {
          // Remove the stale offer without blocking the public fees page.
          reset(reason);
        }
      }
      for (const type of actions) fees.addEventListener(type, inspectFees);
      remember(status);
      remember(fees);
      remember(note);
      review.append(link, note);
      const mobile = browserLink(mobileWallet, result.url, doc);
      if (mobile) {
        const info = doc.createElement('p');
        info.textContent = mobile.disclosure + ' Verify the wallet and network again in the app.';
        remember(info);
        review.append(info, marketLink('Open Bitpont in ' + mobile.name, mobile.href));
      }
      remember(review);
      if (followCancel) {
        cancel.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }
    }
    // Timers can be delayed in background tabs. Check again on link activation.
    if (delay !== undefined) {
      timer = setTimeout(() => reset('expired'), Math.min(delay, 2147483647));
    }
  }

  async function refresh() {
    if (destroyed) return;
    reset('checking');
    const { left: delay, reason } = reviewWindow();
    if (reason || destroyed) return reset(reason);
    if (!parseFundingOrder(terms, config.mode)) return reset('unsupported');
    const current = pending = new AbortController();
    // A wallet RPC may never settle. Let the shopper retry after the
    // balance read window without extending the invoice or retrying for them.
    const limit = config.mode === 'usdc' ? 15000 : 2147483647;
    function stopRead() {
      if (current !== pending) return;
      const retry = delay > limit && config.mode === 'usdc';
      reset(reviewWindow().reason ?? (retry ? 'timeout' : 'expired'));
    }
    timer = setTimeout(stopRead, Math.min(delay, limit));
    try {
      const snapshot = await read(current.signal);
      if (current !== pending) return;
      clearTimeout(timer);
      const { left, reason: stopped } = reviewWindow();
      if (current !== pending) return;
      if (stopped) return reset(stopped);
      if (delay - left >= limit) return stopRead();
      const result = config.inspect(terms, snapshot);
      show(result, result.validUntil, snapshot?.source);
    } catch {
      if (current === pending) reset(reviewWindow().reason ?? 'unknown');
    } finally {
      if (current === pending) pending = undefined;
    }
  }

  function hide() { reset(reviewWindow().reason ?? 'returned'); }
  function destroy() {
    if (destroyed) return;
    reset();
    destroyed = true;
    for (const type of actions) scope.removeEventListener(type, rejectCopy, true);
    doc.removeEventListener('visibilitychange', hide);
    doc.defaultView.removeEventListener('pagehide', hide);
    doc.defaultView.removeEventListener('focus', hide);
    root.replaceChildren();
    onDestroy?.();
  }
  doc.addEventListener('visibilitychange', hide);
  doc.defaultView.addEventListener('pagehide', hide);
  doc.defaultView.addEventListener('focus', hide);
  check.addEventListener('click', refresh);
  cancel.addEventListener('click', destroy);
  reset();
  return { destroy, invalidate: () => reset() };
}
