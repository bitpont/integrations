// Optional Dawn 16.2.0 page cart. Leave the section inert without the expected theme hooks.
(() => {
  // An older cached asset must not activate a new section without the product-form guard.
  const template = 'template[data-bitpont-dawn-v2]';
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
  let revision = 0;
  let active;
  let waitForEdit = false;
  let needsReload = false;

  function clear() {
    revision++;
    active?.abort();
    active = undefined;
    host.replaceChildren();
  }

  function requireReload() {
    needsReload = true;
    clear();
  }

  function ready() {
    const rows = document.querySelector('cart-items #main-cart-items');
    const footer = document.getElementById('main-cart-footer');
    const inputs = rows?.querySelectorAll('input.quantity__input');
    const errors = document.querySelectorAll('#cart-errors, cart-items .cart-item__error-text');
    return host.isConnected && source.isConnected && !saves.size && !waitForEdit && !needsReload &&
      inputs?.length && footer && !footer.classList.contains('is-empty') &&
      !rows.classList.contains('cart__items--disabled') &&
      [...inputs].every(input => input.validity.valid && input.value === input.defaultValue) &&
      ![...errors].some(error => error.textContent.trim());
  }

  function show() {
    // Only the local, server-rendered template can supply link markup.
    host.replaceChildren(source.content.cloneNode(true));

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
    if (revision !== ticket || !ready()) return;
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
      if (controller.signal.aborted || revision !== ticket || !ready() ||
          fragment.content.childElementCount !== 1 || wrapper.id !== section.id ||
          wrapper.querySelector(template)?.innerHTML !== original ||
          source.innerHTML !== original) return;
      show();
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
    if (event.target.closest?.('product-form')) requireReload();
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
  if (ready()) show();
})();
