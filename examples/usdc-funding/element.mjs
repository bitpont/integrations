import { fundingOptions } from './funding.mjs';

// Host both files together. No remote scripts, wallet discovery or requests.
class BitpontFunding extends HTMLElement {
  static observedAttributes = ['network', 'asset', 'native-bridges'];

  // Only remember an explicit choice. Never carry over a destination URL.
  #source;

  constructor() {
    super();
    this.attachShadow({mode: 'open'});
  }

  connectedCallback() { this.render(); }
  attributeChangedCallback() { if (this.isConnected) this.render(); }

  render() {
    const root = this.shadowRoot;
    root.querySelector('.action')?.removeAttribute('href');
    root.replaceChildren();
    const options = fundingOptions({
      network: this.getAttribute('network'), asset: this.getAttribute('asset')
    }, {nativeBridges: this.hasAttribute('native-bridges')});
    if (!options.length) {
      root.textContent = 'Check the destination network and USDC contract or mint.';
      return;
    }

    // The markup is constant. Dynamic labels and destinations come from the allowlist.
    root.innerHTML = `
      <style>
        :host {display:block; color:inherit; font:inherit}
        label {font-size:.875em; font-weight:600}
        select, .action {box-sizing:border-box; width:100%; min-height:46px; color:inherit;
          font:inherit; border:1px solid #87969a; border-radius:9px; padding:10px 12px}
        select {margin:8px 0 16px; background:transparent; color-scheme:inherit}
        .action {display:block; text-align:center; font-weight:600; background:#075b50;
          border-color:#075b50; color:white; text-decoration:none; line-height:1.45}
        .action[hidden] {display:none}
        .action:hover {background:#06473f}
        a {color:inherit; text-underline-offset:3px}
        p {font-size:.86em; line-height:1.55; margin:14px 0 0}
      </style>
      <label>I have<select></select></label>
      <a class="action" target="_blank" rel="noopener noreferrer"></a>
      <p>Opens Bitpont in a new tab. Check the recipient, minimum received, gas and
      <a href="https://www.bitpont.com/fees/" target="_blank" rel="noopener noreferrer">fees</a>.
      Funding your wallet is separate from paying a merchant.</p>`;
    const select = root.querySelector('select');
    const link = root.querySelector('.action');
    for (const {inputSymbol, from} of options) {
      select.add(new Option(inputSymbol + ' on ' + from.name));
    }
    // A destination can change in two attribute updates. Keep the source
    // through the intermediate invalid pair, then match both chain and asset.
    const index = this.#source ? options.findIndex(({ from, inputSymbol }) =>
      from.network === this.#source.network && inputSymbol === this.#source.symbol
    ) : 0;
    if (index < 0) {
      const prompt = new Option('Choose another source');
      prompt.disabled = true;
      select.add(prompt);
    }
    select.selectedIndex = index < 0 ? options.length : index;

    const update = (remember) => {
      if (!root.contains(select)) return;
      const option = options[select.selectedIndex];
      link.hidden = !option;
      if (!option) {
        link.removeAttribute('href');
        link.textContent = '';
        return;
      }
      if (remember) this.#source = { network: option.from.network, symbol: option.inputSymbol };
      link.href = option.url;
      link.textContent = option.label + ' ↗';
    };
    select.addEventListener('input', () => update(true));
    select.addEventListener('change', () => update(true));

    // A host can restore a selection without dispatching either event.
    // Refresh the label and require a new action before opening that market.
    function verify(event) {
      const current = options[select.selectedIndex];
      if (this.isConnected && root.contains(link) && current && link.href === current.url) return;
      event.preventDefault();
      if (this.isConnected && root.contains(select)) update(true);
    }
    for (const action of ['click', 'auxclick', 'contextmenu', 'dragstart']) {
      link.addEventListener(action, verify.bind(this));
    }
    update(false);
  }
}

customElements.define('bitpont-usdc-funding', BitpontFunding);
