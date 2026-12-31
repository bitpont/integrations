"""Build the offline Stripe walkthrough from the checkout using only Python 3."""
import argparse
import base64
import hashlib
import io
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[2]
FOLDER = 'examples/usdc-funding/'
FILES = [
    'LICENSE', 'tests/stripe.test.mjs', 'tests/stripe-package.test.mjs',
    FOLDER + 'STRIPE.md', FOLDER + 'funding.mjs', FOLDER + 'stripe.mjs',
    FOLDER + 'stripe-checkout.html', FOLDER + 'package_stripe.py',
]
GUIDE = """# Try a Stripe checkout offline

Open [Bitpont-Stripe-checkout-test.html](Bitpont-Stripe-checkout-test.html) in a browser.
Use this file for a preview without a server. The HTML under examples is developer
source and loads sibling modules from a local server.

1. Choose **Crypto** and then **Base**. Inspect the ETH swap or expand
   **Bridge USDC to Base from another network** and choose Ethereum.
   The market address appears on the page. No external tab should open.
2. Switch to **Card**. The links and preview should disappear. Choose **Crypto**
   and **Solana** to see a SOL swap and a bridge from Base.
3. Try **Cancel during check**, then **Open order** and a fresh network choice.
   Simulate submission to check that funding controls disappear before payment.

This is a fictional USD order and a simulated Payment Element. The preview
does not connect a wallet, send orders, get live quotes or move funds. Bitpont
may earn fees on real routes. Check the recipient, network, gas, quote expiry
and minimum after costs. Confirm credit in the shopper's wallet before making
a separate merchant payment. A market selection cannot confirm settlement.

For a real integration read the [merchant guide](examples/usdc-funding/STRIPE.md).
Keep the simulated provider and controls out of production.

## Optional developer checks

Use Node.js 24 and Python 3 from this extracted folder.

```sh
node --test tests/stripe.test.mjs tests/stripe-package.test.mjs
python3 -I -B examples/usdc-funding/package_stripe.py another-copy.zip
```

Check the files with `shasum -a 256 -c SHA256SUMS` or `sha256sum -c SHA256SUMS`.
The standalone HTML inlines the two reviewed modules and restricts scripts and
styles to the bundled content.

[License](LICENSE) · [File checksums](SHA256SUMS)
"""


def load(name):
    path = ROOT / name
    if not path.is_file() or path.resolve() != path or not path.stat().st_size:
        raise ValueError('Missing or unsafe source file ' + name)
    # Normalize text checkouts before hashing the inline script and style.
    return path.read_text(encoding='utf-8').encode()


def replace_once(text, before, after):
    if text.count(before) != 1:
        raise ValueError('Unexpected template or module dependency')
    return text.replace(before, after)


def render(files):
    page = files[FOLDER + 'stripe-checkout.html'].decode()
    panel = files[FOLDER + 'stripe.mjs'].decode()
    funding = files[FOLDER + 'funding.mjs'].decode()
    license_text = files['LICENSE'].decode()
    # Inline only the two reviewed sibling imports. Keep a single module scope.
    panel = replace_once(panel, "import { fundingOptions, markets } from './funding.mjs';", funding)
    if re.search(r'</script|^\s*import\b', panel, re.I | re.M) or '--' in license_text:
        raise ValueError('Unexpected module or license content')
    page = replace_once(page,
        "import { mountStripeFundingPreview, stripeFundingWindow } from './stripe.mjs';", panel)
    page = replace_once(page, '<script type="module">',
        '<!-- Standalone checkout preview with inlined Stripe and funding modules.\n'
        + license_text + '\n-->\n  <script type="module">')
    for tag, policy in [('script', "'self' 'unsafe-inline'"), ('style', "'unsafe-inline'")]:
        blocks = re.findall('<' + tag + r'\b[^>]*>(.*?)</' + tag + '>', page, re.S | re.I)
        if len(blocks) != 1:
            raise ValueError('Expected one inline ' + tag)
        content = blocks[0]
        if tag == 'script' and re.search(r'^\s*import\b', content, re.M):
            raise ValueError('Unexpected preview import')
        digest = base64.b64encode(hashlib.sha256(content.encode()).digest()).decode()
        page = replace_once(page, tag + '-src ' + policy, tag + "-src 'sha256-" + digest + "'")
    return page.encode()


def build():
    files = {name: load(name) for name in FILES}
    files['Bitpont-Stripe-checkout-test.html'] = render(files)
    files['README.md'] = GUIDE.encode()
    files['SHA256SUMS'] = ''.join(
        f'{hashlib.sha256(data).hexdigest()}  {name}\n' for name, data in sorted(files.items())
    ).encode()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as archive:
        for name, data in sorted(files.items()):
            item = zipfile.ZipInfo('bitpont-stripe/' + name)
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            archive.writestr(item, data)
    return buf.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='A new ZIP path')
    output = parser.parse_args().output
    if output.suffix.lower() != '.zip':
        parser.error('Choose a new .zip file')
    payload = build()
    with output.open('xb') as dest:
        dest.write(payload)
    print(hashlib.sha256(payload).hexdigest(), '  ', output, sep='')
