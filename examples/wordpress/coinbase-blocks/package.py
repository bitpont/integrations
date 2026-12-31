"""Build the WordPress upload from the reviewed Checkout Blocks files."""
import argparse
import hashlib
import io
from pathlib import Path
import zipfile


def build():
    here = Path(__file__).resolve().parent
    files = [here / 'bitpont-base-blocks.php', here / 'checkout.js', here.parents[2] / 'LICENSE']
    data = io.BytesIO()
    with zipfile.ZipFile(data, 'w') as archive:
        for path in files:
            if path.is_symlink() or not path.is_file() or not path.stat().st_size:
                raise ValueError(f'Expected a nonempty regular file at {path}')
            # Fixed metadata and no compression keep the output independent of
            # checkout times, local permissions, host OS and zlib versions.
            entry = zipfile.ZipInfo('bitpont-base-blocks/' + path.name, (2000, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes())
    return data.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='New .zip file to create')
    output = parser.parse_args().output
    if output.suffix.lower() != '.zip':
        parser.error('Choose an output path ending in .zip')
    package = build()
    try:
        with output.open('xb') as target:
            target.write(package)
    except FileExistsError:
        parser.error(f'{output} already exists. Choose a new file.')
    print(hashlib.sha256(package).hexdigest(), output, sep='  ')
