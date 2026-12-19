// A read-only local data backend for OpenBB / FINOS Workspace. Node.js 24.
import {existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';

const API = 'https://www.bitpont.com/api/v1/read/';
const markets = {
  gmx: {
    name: 'GMX open interest', resource: 'gmx.markets', path: 'gmx.markets',
    description: 'Share of open interest on each side, calculated from integer amounts.',
    columns: [['market', 'Market'], ['longPct', 'Long %'], ['shortPct', 'Short %'], ['updatedUtc', 'Updated (UTC)']],
    foot: 'Shares are percentages of combined long and short interest. A dash means the total is zero.'
  },
  pendle: {
    name: 'Pendle yield spread', resource: 'pendle.markets', path: 'pendle.markets?network=arbitrum',
    description: 'Compare implied APY with underlying APY by maturity on Arbitrum.',
    columns: [['market', 'Asset'], ['maturity', 'Maturity'], ['impliedPct', 'Implied %'], ['underlyingPct', 'Underlying %'], ['spreadBp', 'Spread (bp)']],
    foot: 'Spread is implied APY minus underlying APY. One basis point equals 0.01 percentage points.'
  }
};

export function catalog(demo = false) {
  const widgets = {}, layout = [];
  for (const [id, info] of Object.entries(markets)) {
    const key = 'bitpont_arbitrum_' + id;
    widgets[key] = {
      name: (demo ? 'Demo · ' : '') + info.name + ' · Arbitrum',
      description: info.description, category: 'Bitpont', subCategory: 'Arbitrum',
      type: 'html', endpoint: id, raw: true, source: demo ? 'Synthetic example' : 'Bitpont',
      staleTime: 30000, gridData: {w: 20, h: 10}
    };
    layout.push({i: key, x: 0, y: layout.length * 10, w: 40, h: 10});
  }
  const apps = [{
    templateId: 'bitpont-arbitrum-markets',
    name: (demo ? 'Demo · ' : '') + 'Bitpont Arbitrum markets',
    description: 'GMX open interest and Pendle yields by maturity.',
    img: '', img_dark: '', img_light: '', allowCustomization: true,
    tabs: {markets: {id: 'markets', name: 'Arbitrum', layout}}, groups: [], prompts: []
  }];
  return {widgets, apps};
}

function requireValue(valid) {
  if (!valid) throw new Error('Invalid, stale or incomplete market snapshot');
}
function timestamp(ms, now) {
  requireValue(Number.isSafeInteger(ms) && ms > 0 && now - ms <= 300000 && ms - now <= 30000);
  return new Date(ms).toISOString();
}
function rate(x) {
  requireValue(Number.isFinite(x) && Math.abs(x) < 1e6);
  return x;
}
function unsigned(value) {
  requireValue(typeof value === 'string' && /^\d{1,78}$/.test(value));
  return BigInt(value);
}
const rounded = n => Number(n.toFixed(2));

function checkFlags(item) {
  requireValue(item && !item.stale && !item.partial && !item.isPartial &&
    !item.degraded && item.available !== false &&
    !['stale', 'partial', 'degraded', 'unavailable', 'expired', 'error'].some(
      flag => flag === item.freshness || flag === item.state || flag === item.status));
}

function hasMore(page) {
  return page?.next || page?.nextCursor || page?.hasMore;
}

export function readSnapshot(id, doc, now = Date.now()) {
  const {data, observedAt} = doc;
  requireValue(Object.hasOwn(markets, id) && doc.resource === markets[id].resource &&
    doc.state === 'available' && doc.freshness === 'observed' && data?.network === 'arbitrum' &&
    !hasMore(doc.pagination) && !hasMore(data.pagination) && !data.hasMore &&
    !data.nextCursor && Array.isArray(data.markets) && data.markets.length &&
    (data.total == null || data.total === data.markets.length));
  checkFlags(doc);
  checkFlags(data);
  const observedUtc = timestamp(observedAt, now);
  const seen = new Set();
  return data.markets.map(m => {
    checkFlags(m);
    requireValue(typeof m.address === 'string' && /^0x[a-f0-9]{40}$/i.test(m.address));
    const address = m.address.toLowerCase();
    requireValue(!seen.has(address));
    seen.add(address);
    const market = id === 'gmx' ? m.symbol : m.name;
    requireValue(typeof market === 'string' && market.trim() && market.length <= 120);
    const base = {market, address, observedUtc};
    if (id === 'gmx') {
      requireValue(m.available === true);
      const long = unsigned(m.longInterest), short = unsigned(m.shortInterest);
      const total = long + short;
      const bp = total ? Number((long * 10000n + total / 2n) / total) : null;
      return {...base, updatedUtc: timestamp(m.updatedAt, now), longRaw: m.longInterest,
        shortRaw: m.shortInterest, longPct: total ? bp / 100 : null,
        shortPct: total ? (10000 - bp) / 100 : null};
    }
    const expiry = Date.parse(m.expiry);
    requireValue(Number.isFinite(expiry) && expiry > now && new Date(expiry).toISOString() === m.expiry);
    const implied = rate(m.impliedApy), underlying = rate(m.underlyingApy);
    return {...base, maturity: m.expiry.slice(0, 10), impliedPct: rounded(implied * 100),
      underlyingPct: rounded(underlying * 100), spreadBp: rounded((implied - underlying) * 10000)};
  }).sort((a, b) => (a.maturity ?? '').localeCompare(b.maturity ?? '') ||
    a.market.localeCompare(b.market) || a.address.localeCompare(b.address));
}

export function sample(id) {
  const at = Date.UTC(2026, 0, 1, 12);
  const rows = id === 'gmx' ? [
    {symbol: 'Example A', longInterest: '760', shortInterest: '240', available: true, updatedAt: at},
    {symbol: 'Example B', longInterest: '420', shortInterest: '580', available: true, updatedAt: at}
  ] : [
    {name: 'Demo USD', expiry: '2027-01-01T00:00:00.000Z', impliedApy: 0.046, underlyingApy: 0.038},
    {name: 'Demo USD', expiry: '2027-06-01T00:00:00.000Z', impliedApy: 0.032, underlyingApy: 0.038}
  ];
  return {resource: markets[id].resource, state: 'available', freshness: 'observed', observedAt: at,
    data: {network: 'arbitrum', markets: rows.map((r, i) => ({...r, address: '0x' + String(i + 1).repeat(40)}))}};
}

export async function fetchMarket(id) {
  if (!Object.hasOwn(markets, id)) throw new Error('Unknown market');
  const res = await fetch(API + markets[id].path, {signal: AbortSignal.timeout(10000), redirect: 'error'});
  if (!res.ok) throw new Error('Market data unavailable');
  return res.json();
}

function escape(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
function page(id, rows, demo, light) {
  const {columns, foot, name} = markets[id];
  const cells = row => columns.map(([k]) => {
    const v = row[k];
    if (k === 'market') return '<th scope="row">' + escape(v) + '<small title="' + row.address +
      '">' + row.address.slice(0, 8) + '…' + row.address.slice(-6) + '</small></th>';
    const value = typeof v === 'number' ? v.toFixed(2) : k === 'updatedUtc' ? v.slice(11, 19) : v;
    return '<td>' + escape(value ?? '—') + '</td>';
  }).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title>
  <style>
  :root{color-scheme:${light ? 'light' : 'dark'};--muted:${light ? '#485e6b' : '#afbfcb'};--accent:${light ? '#086653' : '#80e5c3'}}
  body{margin:12px;font:14px/1.45 system-ui;color:CanvasText;background:Canvas}
  header{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap}
  b{color:var(--accent)}span,p,small,thead{font-size:12px;color:var(--muted)}
  small{display:block;font:11px/1.6 monospace}div{overflow:auto}
  table{width:100%;margin-top:8px;border-collapse:collapse;font-variant-numeric:tabular-nums}
  th,td{padding:9px 7px;text-align:right;white-space:nowrap;border-bottom:1px solid #879ba744}
  th:first-child{text-align:left}th{font-weight:550}p{margin:10px 0}
  </style><header><b>${demo ? 'Synthetic demo' : 'Arbitrum'} · ${name}</b>
  <span>${rows[0].observedUtc.slice(0,19).replace('T',' ')} UTC</span></header>
  <div><table aria-label="${name}"><thead><tr>${columns.map(([, title]) =>
    '<th scope="col">' + title + '</th>').join('')}</tr></thead>
  <tbody>${rows.map(r => '<tr>' + cells(r) + '</tr>').join('')}</tbody></table></div>
  <p>${foot}</p></html>`;
}

export function createBackend({demo = false, load = fetchMarket} = {}) {
  const {widgets, apps} = catalog(demo);
  const cache = new Map();
  async function getRows(id) {
    if (demo) {
      const doc = sample(id);
      return readSnapshot(id, doc, doc.observedAt).map(row => ({...row, synthetic: true}));
    }
    const old = cache.get(id);
    if (old && old.until > Date.now()) return readSnapshot(id, await old.data);
    const entry = {until: Date.now() + 30000, data: Promise.resolve().then(() => load(id))};
    cache.set(id, entry);
    return readSnapshot(id, await entry.data);
  }
  return createServer(async (req, res) => {
    const origin = req.headers.origin;
    const json = (code, data) => res.writeHead(code, {'Content-Type': 'application/json; charset=utf-8'}).end(JSON.stringify(data));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!['localhost', '127.0.0.1', 'host.docker.internal', 'bitpont-markets'].includes(req.headers.host?.split(':')[0])) return json(403, {error:'Host denied'});
    if (origin) {
      if (!['http://localhost:3000', 'http://127.0.0.1:3000', 'https://pro.openbb.co'].includes(origin)) return json(403, {error:'Origin denied'});
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Desk');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    let url;
    try { url = new URL(req.url, 'http://localhost'); }
    catch { return json(400, {error:'Invalid URL'}); }
    const id = url.pathname.slice(1);
    if (!['', 'widgets.json', 'apps.json'].includes(id) && !Object.hasOwn(markets, id)) return json(404, {error:'Unknown endpoint'});
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (req.method !== 'GET') return json(405, {error:'GET only'});
    if (!id) return json(200, {name:'Bitpont Arbitrum markets', demo});
    if (id === 'widgets.json') return json(200, widgets);
    if (id === 'apps.json') return json(200, apps);
    try {
      const rows = await getRows(id);
      if (['true','1'].includes(url.searchParams.get('raw'))) return json(200, rows);
      const html = page(id, rows, demo, url.searchParams.get('theme') === 'light');
      res.writeHead(200, {'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"}).end(html);
    } catch {
      json(503, {error:'A complete fresh snapshot is unavailable. Try again in 30 seconds.'});
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.some(x => !['--demo', '--container'].includes(x))) throw new Error('Expected --demo or --container');
  const demo = args.includes('--demo'), container = args.includes('--container');
  if (container && !existsSync('/.dockerenv')) throw new Error('Use --container only inside Docker');
  const host = container ? '0.0.0.0' : '127.0.0.1';
  const address = container ? 'bitpont-markets' : host;
  createBackend({demo}).listen(5050, host, () =>
    console.log('Bitpont ' + (demo ? 'demo' : 'live') + ' at http://' + address + ':5050'));
}
