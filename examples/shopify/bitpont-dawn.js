// Optional Dawn 16.2.0 page cart. Leave the section inert without the expected theme hooks.
(() => {
  // An older cached asset must not activate a new section without the checkout guards.
  const template = 'template[data-bitpont-dawn-v3]';
  const sources = document.querySelectorAll(template);
  const source = sources[0];
  const section = source?.closest('.shopify-section');
  const host = section?.querySelector('[data-bitpont-help]');
  const id = section?.id.match(/^shopify-section-([\w-]+)$/)?.[1];
  const saves = customElements.get('cart-items')?.pendingQuantitySaves;
  if (sources.length !== 1 || !host || !id || host.hasChildNodes() ||
      !(saves instanceof Set) ||
      document.querySelector('cart-drawer, quick-add-bulk, quick-order-list, product-form [type="submit"].loading') ||
      typeof subscribe !== 'function' || typeof PUB_SUB_EVENTS === 'undefined' ||
      !PUB_SUB_EVENTS.cartUpdate) return;

  const original = source.innerHTML;
  const activations = ['click', 'auxclick', 'contextmenu', 'dragstart'];
  const marker = 'data-bitpont-dawn-market';
  const selector = 'a[' + marker + ']';
  const mounted = new Set();
  let revision = 0;
  let active;
  let waitForEdit = false;
  let needsReload = false;

  function clear() {
    revision++;
    active?.abort();
    active = undefined;
    // A long press or another handler can retain a link after the panel is gone.
    for (const link of mounted) link.removeAttribute('href');
    mounted.clear();
    for (const copy of document.querySelectorAll(selector)) copy.removeAttribute('href');
    host.replaceChildren();
  }

  function requireReload() {
    needsReload = true;
    clear();
  }

  function reviewCart() {
    const rows = document.querySelector('cart-items #main-cart-items');
    const footer = document.getElementById('main-cart-footer');
    const inputs = rows?.querySelectorAll('input.quantity__input');
    const errors = document.querySelectorAll('#cart-errors, cart-items .cart-item__error-text');
    const ready = host.isConnected && source.isConnected && !saves.size && !waitForEdit && !needsReload &&
      inputs?.length && footer && !footer.classList.contains('is-empty') &&
      !rows.classList.contains('cart__items--disabled') &&
      [...inputs].every(input => input.validity.valid && input.value === input.defaultValue) &&
      ![...errors].some(error => error.textContent.trim());
    return ready ? [...inputs].map(input => ({ input, value: input.value })) : null;
  }

  function matchesCart(review) {
    const current = reviewCart();
    return current?.length === review.length &&
      current.every(({ input, value }, i) => input === review[i].input && value === review[i].value);
  }

  // A sticky summary can copy the markup without copying the link listeners.
  // Check identity even when a cached copy appears after another cart refresh.
  function rejectCopy(event) {
    const link = event.target.closest?.(selector);
    if (!link || mounted.has(link)) return;
    event.preventDefault();
    link.removeAttribute('href');
  }
  for (const type of activations) document.addEventListener(type, rejectCopy, true);

  function show(review) {
    if (!review) return;
    // Only the local, server-rendered template can supply link markup.
    host.replaceChildren(source.content.cloneNode(true));

    // A restored quantity or late error can appear without an input event.
    for (const link of host.querySelectorAll('a[href]')) {
      const expected = link.href;
      link.setAttribute(marker, '');
      mounted.add(link);
      function guard(event) {
        const current = mounted.has(link) && host.contains(link);
        if (current && link.href === expected && matchesCart(review)) return;
        event.preventDefault();
        if (current) clear();
        else link.removeAttribute('href');
      }
      for (const type of activations) link.addEventListener(type, guard);
    }

    // Dawn hides the native disclosure marker. Keep summary as the only control.
    const details = host.firstElementChild;
    const summary = details?.querySelector('summary');
    if (!summary) return;
    Object.assign(summary.style, {
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      gap: '0.5em', fontWeight: '600'
    });
    const indicator = document.createElement('span');
    indicator.setAttribute('aria-hidden', 'true');
    const sync = () => { indicator.textContent = details.open ? '−' : '+'; };
    sync();
    summary.append(indicator);
    details.addEventListener('toggle', sync);
  }

  async function refresh(ticket) {
    if (revision !== ticket) return;
    const review = reviewCart();
    if (!review) return;
    const controller = new AbortController();
    active = controller;
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const url = new URL(location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('section_id', id);
      const response = await fetch(url, {
        signal: controller.signal, mode: 'same-origin', redirect: 'error',
        cache: 'no-store', referrerPolicy: 'no-referrer'
      });
      if (!response.ok) return;
      const fragment = document.createElement('template');
      fragment.innerHTML = await response.text();
      const wrapper = fragment.content.firstElementChild;
      if (controller.signal.aborted || revision !== ticket || !matchesCart(review) ||
          fragment.content.childElementCount !== 1 || wrapper.id !== section.id ||
          wrapper.querySelector(template)?.innerHTML !== original ||
          source.innerHTML !== original) return;
      show(review);
    } catch {
      // No link on a failed or superseded read. Checkout stays under Dawn's control.
    } finally {
      clearTimeout(timer);
      if (active === controller) active = undefined;
    }
  }

  function edit(event) {
    const selector = event.type === 'click' ? 'cart-items cart-remove-button' : 'cart-items .quantity__input';
    if (!event.target.closest?.(selector)) return;
    waitForEdit = saves.size > 0;
    clear();
  }

  // A product add can overlap a quantity save. Its response is only the added line.
  // Leave Dawn in charge of the popup and both checkout forms.
  document.addEventListener('submit', event => {
    const form = event.target;
    if (form.id === 'cart' || form.id === 'cart-notification-form' || form.closest?.('product-form')) {
      requireReload();
    }
  }, true);
  for (const type of ['input', 'change', 'click']) document.addEventListener(type, edit, true);
  for (const type of ['lines-update', 'error', 'discount-update', 'attributes-update']) {
    document.addEventListener('shopify:cart:' + type, clear, true);
  }
  window.addEventListener('pagehide', () => {
    // A cached page can resume with the previous save still in flight.
    waitForEdit = true;
    clear();
  });
  subscribe(PUB_SUB_EVENTS.cartUpdate, event => {
    if (event?.source !== 'cart-items') return requireReload();
    clear();
    if (needsReload || event.cartData?.errors || !(event.cartData?.item_count > 0)) return;
    if (saves.size > 1) waitForEdit = true;
    const ticket = revision;
    // Dawn publishes before removing the save from its pending set.
    setTimeout(() => refresh(ticket), 0);
  });
  show(reviewCart());
})();
