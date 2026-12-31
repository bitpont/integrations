// Serve only this app's static files. No directory listing, uploads or outbound requests.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/manifest.json', ['manifest.json', 'application/json']],
  ['/icon.svg', ['icon.svg', 'image/svg+xml']],
  ['/app.js', ['dist/app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);
for (const pair of files.values()) pair[0] = readFileSync(new URL(pair[0], import.meta.url));

const host = 'localhost:43851';
const safe = 'https://app.safe.global';
const server = createServer((req, res) => {
  const path = req.url.split('?')[0];
  const file = files.get(path);
  if (req.headers.host !== host || !file || !['GET','HEAD','OPTIONS'].includes(req.method)) {
    res.writeHead(404).end();
    return;
  }
  if (path === '/manifest.json' || path === '/icon.svg') {
    res.setHeader('Access-Control-Allow-Origin', safe);
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    if (req.headers.origin === safe) res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors " + safe);
  if (req.method === 'OPTIONS') res.writeHead(204).end();
  else res.writeHead(200, {'Content-Type':file[1]}).end(req.method === 'HEAD' ? undefined : file[0]);
});
server.on('error', () => { console.error('Cannot open localhost:43851. Stop any previous instance and try again.'); process.exitCode = 1; });
server.listen(43851, '127.0.0.1', () => console.log('Open http://' + host + '/ or add it as a custom app in Safe. Press Ctrl+C to stop.'));
