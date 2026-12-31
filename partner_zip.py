"""Build the partner archive from a reviewed list without deployment tools or a nested archive."""
import json
from pathlib import Path
import zipfile

base = Path(__file__).resolve().parent
version = json.loads((base / 'package.json').read_text(encoding='utf-8'))['version']
if version != '1.3.0':
    raise ValueError('Check the partner archive contents before changing the version')

files = {
    '': ('PARTNERS.md','DATA.md','LICENSE'),
    'examples': ('markets.mjs','quote.mjs'),
    'examples/usdc-funding': ('funding.mjs', 'safe-payouts.mjs', 'SOLANA-WALLET.md',
                              'solana-pay.mjs', 'solana-wallet.mjs', 'source-panel.mjs'),
    'examples/wordpress/coinbase': ('README.md', 'bitpont-base-help.php', 'package.php', 'test.php'),
    'core': ('catalogue.mjs', 'market-data.mjs', 'market-quote.mjs', 'quote.mjs',
             'display.mjs', 'routes.mjs', 'check.mjs', 'routes.test.mjs', 'amount-bounds.test.mjs'),
    'core/cases': ('base.json', 'bsc.json'),
    'dist': ('studio.html', 'studio.css', 'studio.js', 'bitpont.js'),
    'bot': ('README.md', 'frameworks.check.mjs', 'index.mjs', 'index.test.mjs'),
    'plugins': ('README.md', 'tools.mjs', 'mcp.mjs', 'mcp.example.json', 'plugins.test.mjs'),
    'relay': ('README.md', 'server.mjs', 'index.mjs', 'relay.test.mjs'),
    'tests': ('catalogue.test.mjs', 'mint-precision.json', 'fixtures.json', 'recorded.json', 'quote.test.mjs', 'market-quote.test.mjs',
              'safe-payouts.test.mjs', 'solana-pay.test.mjs'),
    'trading': ('README.md', '__init__.py', 'worker.mjs', 'offline.mjs', 'test_trading.py'),
}
paths = sorted(Path(folder, name).as_posix() for folder, names in files.items() for name in names)
for name in paths:
    path = base / name
    if not path.is_file() or path.is_symlink() or path.resolve().relative_to(base).as_posix() != name:
        raise ValueError('Missing or unsafe source path ' + name)

with zipfile.ZipFile(base / f'Bitpont-Partner-Kit-{version}.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for name in paths:
        target = 'README.md' if name == 'PARTNERS.md' else name
        entry = zipfile.ZipInfo('Bitpont-Partner-Kit/' + target, (2026, 12, 19, 0, 0, 0))
        entry.create_system = 3  # Identical ZIP metadata on Windows and Linux.
        entry.external_attr = 0o100644 << 16
        z.writestr(entry, (base / name).read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
