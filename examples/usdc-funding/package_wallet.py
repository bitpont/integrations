"""Build the standalone review ZIP without changing the versioned Partner Kit."""
import argparse
import base64
import hashlib
import html
import io
from pathlib import Path
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
FOLDER = 'examples/usdc-funding/'
FILES = [
    'LICENSE', 'tests/coinbase-checkout.test.mjs', 'tests/mipd-funding.test.mjs',
    FOLDER + 'MIPD.md', FOLDER + 'COINBASE.md', FOLDER + 'funding.mjs',
    FOLDER + 'source-panel.mjs', FOLDER + 'mipd-funding.mjs', FOLDER + 'coinbase-checkout.mjs',
    FOLDER + 'wallet-checkout.html', FOLDER + 'wallet-checkout.mjs',
]
GUIDE = """# Try a Base USDC checkout

Open [checkout.html](checkout.html) in a browser. It works offline without an
extension, wallet or credentials. All orders and balances are synthetic. Market
and fee links open Bitpont online. Leave those links closed for offline testing.
Use the checkout.html at the top level. The source template inside examples
uses separate modules and requires a local web server.

1. Choose **Check funding balances**. The order needs 25.01 USDC on Base and
   the sample wallet holds 18.01. The offer checks a selected input of 8
   Binance-Peg USDC and a separate BNB reserve for a 7 USDC gap.
2. Select **ETH on Base** and check again to see the swap instead.
3. Choose **Wallet account changes**, **Payment pending** or a covered order.
   No market should be available. Select an open order to start again.
4. Choose **Skip funding** to continue without a market. The demo never pays.

## Integrate

Start with the [wallet picker](examples/usdc-funding/MIPD.md) or
[Coinbase Business checkout](examples/usdc-funding/COINBASE.md). Copy the
four adapter modules together. Keep the simulated wallet and merchant records
in wallet-checkout.mjs out of production. Use authenticated server reads,
independent payer checks and fresh gas estimates. Always leave checkout available.

Before funding, verify the receiving wallet, networks, quote expiry and minimum
received after fees. Bitpont can earn fees. Recheck the credit and payment
status on return. Approval and settlement are separate from funding.

From this folder, run the offline tests with Node.js 24.

```sh
node --test tests/coinbase-checkout.test.mjs tests/mipd-funding.test.mjs
```

[License](LICENSE) · [File checksums](SHA256SUMS)
"""


def load(name):
    path = ROOT / name
    if not path.is_file() or path.resolve() != path or not path.stat().st_size:
        raise ValueError('Missing or unsafe source file ' + name)
    return path.read_bytes()


def offline_page(files):
    # Bundle only the reviewed modules from the same snapshot used for the ZIP.
    with tempfile.TemporaryDirectory() as temp:
        for name, content in files.items():
            if name.startswith(FOLDER) and name.endswith('.mjs'):
                (Path(temp) / Path(name).name).write_bytes(content)
        script = subprocess.check_output(['node', '-e', """
            const { buildSync } = require('esbuild');
            const build = buildSync({
              absWorkingDir: process.argv[1], entryPoints: ['wallet-checkout.mjs'],
              bundle: true, write: false, format: 'iife', target: 'es2022',
              charset: 'utf8', metafile: true
            });
            const expected = require('node:fs').readdirSync(process.argv[1]).sort();
            if (JSON.stringify(Object.keys(build.metafile.inputs).sort()) !== JSON.stringify(expected))
              throw Error('Unexpected checkout dependency');
            process.stdout.write(build.outputFiles[0].contents);
        """, temp], cwd=ROOT)
    page = files[FOLDER + 'wallet-checkout.html'].decode()
    if b'</script' in script.lower():
        raise ValueError('Inline script contains a closing tag')
    digest = base64.b64encode(hashlib.sha256(script).digest()).decode()
    for placeholder, content in [
        ("script-src 'self'", "script-src 'sha256-" + digest + "'"),
        ('See LICENSE at the repository root.', html.escape(files['LICENSE'].decode())),
        ('<script type="module" src="./wallet-checkout.mjs"></script>', '<script>' + script.decode() + '</script>'),
    ]:
        if page.count(placeholder) != 1:
            raise ValueError('Unexpected checkout template')
        page = page.replace(placeholder, content)
    return page.encode()


def build():
    files = {name: load(name) for name in FILES}
    files['checkout.html'] = offline_page(files)
    files['README.md'] = GUIDE.encode()
    files['SHA256SUMS'] = ''.join(
        f'{hashlib.sha256(data).hexdigest()}  {name}\n' for name, data in sorted(files.items())
    ).encode()
    # Store fixed metadata and uncompressed bytes for reproducible archives.
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as archive:
        for name, data in sorted(files.items()):
            entry = zipfile.ZipInfo('Bitpont-Wallet-Checkout/' + name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)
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
    print(hashlib.sha256(payload).hexdigest(), ' ', output, sep='')
