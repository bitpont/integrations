// Local developer preview only. Production sites mount createRelay on their HTTPS origin.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createRelay} from './index.mjs';

const files = new Map([
  ['/', ['studio.html','text/html']],
  ['/studio.html', ['studio.html','text/html']],
  ['/studio.js', ['studio.js','text/javascript']],
  ['/studio.css', ['studio.css','text/css']],
  ['/bitpont.js', ['bitpont.js','text/javascript']],
]);

export function preview({origin='http://127.0.0.1:8787', transport=fetch} = {}) {
  const relay = createRelay({origin,transport});
  const host = new URL(origin).host;
  return createServer({headersTimeout: 8000, requestTimeout: 10000, maxHeaderSize: 16384},
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      if (req.headers.host !== host) return res.writeHead(403).end();
      if (req.url === '/bitpont/quote') return relay(req,res);
      if (!files.has(req.url)) return res.writeHead(404).end();
      if (!['GET','HEAD'].includes(req.method)) return res.writeHead(405, {Allow:'GET, HEAD'}).end();
      const [filename, type] = files.get(req.url);
      let file;
      try { file = await readFile(new URL('../dist/'+filename, import.meta.url)); }
      catch { return res.writeHead(503, {'Content-Type':'text/plain'}).end('Build the widget assets first.'); }
      res.writeHead(200, {
        'Content-Type': type+'; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Content-Length': file.length
      });
      res.end(req.method === 'HEAD' ? undefined : file);
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  preview().listen(8787, '127.0.0.1', () => console.log('Bitpont preview at http://127.0.0.1:8787/'));
