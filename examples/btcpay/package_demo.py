"""Build the offline BTCPay walkthrough from the checkout using only Python 3."""
import argparse
import base64
import hashlib
import html
import io
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[2]
FOLDER = 'examples/btcpay/'
FILES = [
    'LICENSE', 'tests/btcpay-funding.test.mjs', 'tests/btcpay-panel.test.mjs',
    'tests/btcpay-package.test.mjs', FOLDER + 'README.md', FOLDER + 'funding.mjs',
    FOLDER + 'panel.mjs', FOLDER + 'simulator.html.in', FOLDER + 'try-btcpay.mjs',
    FOLDER + 'package_demo.py',
]
GUIDE = """# Try an invoice with a 7 USDC gap

Open [Bitpont-BTCPay-Simulator.html](Bitpont-BTCPay-Simulator.html) locally.
No server, installation, wallet or credentials are needed. Leave market links
closed to stay offline. They lead to the real Bitpont site. Bitpont can earn fees.

1. With **18 USDC** on Base, choose **Binance-Peg USDC on BNB** and select
   **Check funding**. Inspect the displayed destination. The invoice needs 25 USDC.
   The simulated 8 tokens on BNB Smart Chain do not guarantee 7 USDC after costs.
2. Open **Test a copied checkout summary**, then **Simulate invoice paid**.
   Both destinations should disappear. Select **Reset sample invoice**.
3. Choose **ETH on Base** and check again to see the swap. Try **No source gas**,
   an unavailable balance or a covered invoice. No funding link should appear.
4. Choose **Expires in 3 seconds** and check a source. Wait for the action to clear.

For a real checkout follow the [merchant guide](examples/btcpay/README.md).
Verify the recipient, gas and a fresh quote's minimum after costs. Confirm
credit on Base before paying the invoice separately. Only the normal merchant
confirmation establishes payment. All records in this walkthrough are synthetic.

## Optional developer checks

Use Node.js 24 and Python 3 from this extracted folder.

```sh
node try-btcpay.mjs 18 solana-usdc
node try-btcpay.mjs 18 bnb-usdc no-gas
node --test tests/btcpay-*.test.mjs
python3 -I -B examples/btcpay/package_demo.py another-copy.zip
```

The terminal shows the server URL. The panel adjusts bridge links to the source
field for smaller screens. Both keep wallet and invoice details out of the link.
To verify the files, run `shasum -a 256 -c SHA256SUMS` or `sha256sum -c SHA256SUMS`.
The HTML combines the two modules with a simulated host and styling. Keep
the template, simulator and terminal examples out of production.

[License](LICENSE) · [File checksums](SHA256SUMS)
"""


def load(name):
    path = ROOT / name
    if not path.is_file() or path.resolve() != path or not path.stat().st_size:
        raise ValueError('Missing or unsafe source file ' + name)
    # Normalize text checkouts before hashing the inline script and style.
    return path.read_text(encoding='utf-8').encode()


def render(files):
    page = files[FOLDER + 'simulator.html.in'].decode()
    funding = files[FOLDER + 'funding.mjs'].decode()
    panel = files[FOLDER + 'panel.mjs'].decode()
    # The only dependency is the exact sibling module included above the panel.
    first, _, panel = panel.partition('\n')
    if first != "import { sources } from './funding.mjs';":
        raise ValueError('Unexpected panel import')
    modules = funding + '\n' + panel
    if re.search(r'</script|^\s*import\b', modules, re.I | re.M):
        raise ValueError('Unexpected module content')
    for key, text in [('MODULES', modules), ('LICENSE', html.escape(files['LICENSE'].decode()))]:
        marker = '@' + key + '@'
        if page.count(marker) != 1:
            raise ValueError('Expected one ' + marker)
        page = page.replace(marker, text)
    for tag in ('script', 'style'):
        blocks = re.findall('<' + tag + r'\b[^>]*>(.*?)</' + tag + '>', page, re.S | re.I)
        marker = '@' + tag.upper() + '_HASH@'
        if len(blocks) != 1 or page.count(marker) != 1:
            raise ValueError('Expected one inline ' + tag)
        digest = hashlib.sha256(blocks[0].encode()).digest()
        page = page.replace(marker, base64.b64encode(digest).decode())
    return page.encode()


def build():
    files = {name: load(name) for name in FILES}
    files['Bitpont-BTCPay-Simulator.html'] = render(files)
    files['README.md'] = GUIDE.encode()
    files['try-btcpay.mjs'] = b"import './examples/btcpay/try-btcpay.mjs';\n"
    files['SHA256SUMS'] = ''.join(
        f'{hashlib.sha256(data).hexdigest()}  {name}\n' for name, data in sorted(files.items())
    ).encode()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as archive:
        for name, data in sorted(files.items()):
            item = zipfile.ZipInfo(name)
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
