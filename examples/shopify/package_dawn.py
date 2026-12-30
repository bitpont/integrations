"""Package the optional Dawn cart pair for review without touching a theme."""
import argparse
import hashlib
import io
from pathlib import Path
import subprocess
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
SCRIPT = 'assets/bitpont-dawn.js'
SECTION = 'sections/bitpont-usdc.liquid'
GUIDE = """# Add optional Base USDC help to Dawn 16.2.0

This Bitpont example is a two-file add-on for the full Shopify cart.
Use an **unpublished duplicate theme**. Do not upload this ZIP as a theme.
Leave help off unless your shop already accepts USDC on Base for your
customers. Use **Page** or **Popup notification** in Theme settings → Cart.
Skip Drawer, bulk ordering, custom carts and other theme versions.

## Install the pair

1. Extract the ZIP. Keep **Show optional Bitpont links** off during updates.
   Back up any existing Bitpont files. Copy both files from this folder to
   the same paths in the duplicate theme. Leave Dawn’s own files alone.

   - [assets/bitpont-dawn.js](assets/bitpont-dawn.js)
   - [sections/bitpont-usdc.liquid](sections/bitpont-usdc.liquid)

2. In the theme editor, open **Cart** and add **Base USDC help** once below
   the cart items. Turn on **Show optional Bitpont links** in this copy only.
   Preview a nonempty USD cart of one-time items. From a popup, choose **View
   cart**. The popup itself keeps its normal checkout actions.
3. Open **Need USDC on Base?** on the full cart. Expect an ETH swap on Base
   and bridges from Solana, Avalanche C-Chain and BNB Smart Chain. Inspect
   the labels without opening a market. The links go to the real Bitpont site.
4. Check for an old cached script. Refresh the eligible preview with caching
   disabled. The v3 marker alone is insufficient. The loaded script should
   contain `data-bitpont-dawn-market`. Compare the served file with the
   SHA-256 below before relying on its cart checks.

   `@SCRIPT_HASH@`

5. On a phone and desktop, edit the quantity. Help should disappear and may
   return collapsed after a successful save. Check that removing the last
   item or receiving a line error leaves no links. A copied summary must
   not open a market. After a product addition or a cached return, let saves
   finish, reload and verify the quantities and total. Stop before payment.

If anything looks stale, turn off the setting. To roll back, remove the
section from the cart template, then restore the previous pair or remove
the two added files. The [checksums](SHA256SUMS) cover this guide, both
theme files and the [license](LICENSE). From this folder, use
`shasum -a 256 -c SHA256SUMS` or `sha256sum -c SHA256SUMS` to verify them.

## Keep funding optional

Prefer direct payment if the shopper holds enough on an accepted network.
This panel cannot check balances, checkout eligibility, quotes or delivery.
Bitpont may earn [fees](https://www.bitpont.com/fees/). Check the exact
asset, network and connected wallet. Use native USDC on Avalanche, distinct
from USDC.e, and verify Binance-Peg USDC on BNB Smart Chain. For a bridge,
check the shopper’s own receiving address on Base. Replace any preset amount.
Check quote expiry, approvals, gas and the minimum after costs. Confirm
credit to the wallet and the current total before paying separately at
checkout. Opening a market cannot pay for an order.
"""


def read(path):
    if not path.is_file() or path.is_symlink() or not path.stat().st_size:
        raise ValueError(f'Expected a regular, nonempty file at {path}')
    return path.read_text(encoding='utf-8').encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def build():
    # Stage only the reviewed inputs. Normalize line endings for Windows checkouts.
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        for name in ('prepare-dawn.mjs', 'bitpont-usdc.liquid', 'bitpont-dawn.js'):
            (root / name).write_bytes(read(HERE / name))
        subprocess.run(['node', 'prepare-dawn.mjs'], cwd=root, check=True,
                       stdout=subprocess.DEVNULL, timeout=30)
        files = {name: read(root / 'bitpont-dawn' / name) for name in (SCRIPT, SECTION)}
    files['LICENSE'] = read(HERE.parents[1] / 'LICENSE')
    files['README.md'] = GUIDE.replace('@SCRIPT_HASH@', digest(files[SCRIPT])).encode()
    files['SHA256SUMS'] = ''.join(
        f'{digest(data)}  {name}\n' for name, data in sorted(files.items())
    ).encode()

    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w') as archive:
        for name, data in sorted(files.items()):
            entry = zipfile.ZipInfo('bitpont-dawn/' + name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)
    return output.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='A new ZIP file')
    path = parser.parse_args().output
    if path.suffix.lower() != '.zip':
        parser.error('Choose a new .zip file')
    payload = build()
    with path.open('xb') as dest:
        dest.write(payload)
    print(digest(payload), '  ', path, sep='')
