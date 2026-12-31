"""Refresh the embedded wallet links and QR codes. Requires Node and Python qrcode."""
import base64
import io
import json
from pathlib import Path
import subprocess

import qrcode

folder = Path(__file__).resolve().parent
selector = folder / 'Bitpont-Wallet-Actions.html'
rows = json.loads(subprocess.check_output([
    'node', '--input-type=module', '-e', """
    import {networks, actionsFor, walletsFor, walletAction} from './links.mjs';
    const rows = networks.flatMap(n => walletsFor(n).flatMap(w =>
      actionsFor(n).map(a => walletAction(n, a, w))));
    console.log(JSON.stringify(rows));
    """
], cwd=folder))


def qr(url):
    buf = io.BytesIO()
    image = qrcode.make(url, box_size=4, border=4)
    image.save(buf, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode('ascii')


def pack(values):
    return json.dumps(values, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')


text = selector.read_text(encoding='utf-8')
before, rest = text.split('const data=', 1)
_, after = rest.split(',get=id=>', 1)
payload = pack(rows) + ',images=' + pack([qr(row['mobile']) for row in rows])
selector.write_text(before + 'const data=' + payload + ',get=id=>' + after, encoding='utf-8', newline='\n')
