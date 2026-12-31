"""Build a standalone Safe demonstration with the repository's pinned esbuild."""
import argparse
import base64
import hashlib
import html
import io
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[3]
FUNDING = 'examples/usdc-funding/'
DEMO = FUNDING + 'safe-demo/'
FILES = [
    'LICENSE', 'tests/safe-payouts.test.mjs',
    FUNDING + 'funding.mjs', FUNDING + 'safe-payouts.mjs',
    DEMO + 'simulator.mjs', DEMO + 'try-safe.mjs', DEMO + 'synthetic-batch.json',
]


def read(name):
    path = ROOT / name
    if not path.is_file() or path.resolve() != path or not path.stat().st_size:
        raise ValueError('Missing or unsafe source file ' + name)
    return path.read_text(encoding='utf-8').encode()


def digest(text):
    return base64.b64encode(hashlib.sha256(text.encode()).digest()).decode()


def render(files):
    # Bundle a clean snapshot so the page and the supplied sources agree.
    tool = ROOT / 'node_modules/esbuild'
    with tempfile.TemporaryDirectory() as tmp:
        for name, data in files.items():
            dest = Path(tmp, name)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        script = subprocess.check_output(['node', '-e', """
            const result = require(process.argv[1]).buildSync({
              entryPoints: [process.argv[2]], bundle: true, write: false,
              platform: 'browser', format: 'iife', charset: 'utf8',
              target: 'es2022', legalComments: 'none'
            });
            process.stdout.write(result.outputFiles[0].contents);
        """, str(tool), DEMO + 'simulator.mjs'], cwd=tmp).decode()
    page = read(DEMO + 'template.html').decode()
    styles = re.findall(r'<style>(.*?)</style>', page, re.S)
    if len(styles) != 1 or re.search(r'</script', script, re.I):
        raise ValueError('Unexpected template or script content')
    for key, value in [
        ('@@STYLE@@', digest(styles[0])), ('@@SCRIPT_HASH@@', digest(script)),
        ('@@LICENSE@@', html.escape(files['LICENSE'].decode())), ('@@SCRIPT@@', script),
    ]:
        if page.count(key) != 1:
            raise ValueError('Missing or duplicate placeholder ' + key)
        page = page.replace(key, value)
    return page.encode()


def build():
    files = {name: read(name) for name in FILES}
    files['README.md'] = read(DEMO + 'README.md')
    files['Bitpont-Safe-Simulator.html'] = render(files)
    files['SHA256SUMS'] = ''.join(
        hashlib.sha256(files[name]).hexdigest() + '  ' + name + '\n' for name in sorted(files)
    ).encode()
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w') as archive:
        for name in sorted(files):
            record = zipfile.ZipInfo('Bitpont-Safe-Review/' + name)
            record.create_system = 3
            record.external_attr = 0o100644 << 16
            archive.writestr(record, files[name])
    return output.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    target = parser.parse_args().output
    if target.suffix.lower() != '.zip':
        parser.error('Choose a new .zip file')
    content = build()
    with target.open('xb') as handle:
        handle.write(content)
