import { fundingOptions } from './funding.mjs';

// Host both files together. No remote scripts, wallet discovery or requests.
class BitpontFunding extends HTMLElement {
  static observedAttributes = ['network', 'asset', 'native-bridges'];

  constructor() {
    super();
    this.attachShadow({mode: 'open'});
  }

  connectedCallback() { this.render(); }
  attributeChangedCallback() { if (this.isConnected) this.render(); }

  render() {
    const root = this.shadowRoot;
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
    function update() {
      const option = options[select.selectedIndex];
      link.href = option.url;
      link.textContent = option.label + ' ↗';
    }
    select.addEventListener('change', update);
    update();
  }
}

customElements.define('bitpont-usdc-funding', BitpontFunding);
