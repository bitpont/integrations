import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createBackend, readSnapshot, sample, fetchMarket} from '../openbb/server.mjs';

const parse = (d, key = 'gmx') => readSnapshot(key, d, d.observedAt);

async function local(t, config) {
  const server = createBackend(config).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  return (path, opts) => fetch('http://127.0.0.1:' + server.address().port + path, opts);
}

test('GMX shares preserve large amounts and handle zero totals', () => {
  const d = sample('gmx');
  const big = '1' + '0'.repeat(49);
  Object.assign(d.data.markets[0], {longInterest: big, shortInterest: '2' + '0'.repeat(49)});
  Object.assign(d.data.markets[1], {longInterest:'0', shortInterest:'0'});
  const [a, b] = parse(d);
  assert.equal(a.longRaw, big);
  assert.deepEqual([a.longPct, a.shortPct], [33.33, 66.67]);
  assert.deepEqual([b.longPct, b.shortPct], [null, null]);
});

test('one-sided open interest remains visible', () => {
  const d = sample('gmx');
  d.data.markets[0].shortInterest = '0';
  assert.equal(parse(d)[0].longPct, 100);
});

test('amounts must be nonnegative integer strings and the market available', () => {
  for (const bad of [null, 100, '3e7', '-1', '1.2', '1'.repeat(79)]) {
    const d = sample('gmx');
    d.data.markets[0].longInterest = bad;
    assert.throws(() => parse(d));
  }
  const d = sample('gmx');
  d.data.markets[0].available = false;
  assert.throws(() => parse(d));
});

test('Pendle keeps distinct maturities and negative spreads in basis points', () => {
  const d = sample('pendle');
  d.data.markets.reverse();
  const rows = parse(d, 'pendle');
  assert.deepEqual(rows.map(r => [r.maturity, r.impliedPct, r.underlyingPct, r.spreadBp]),
    [['2027-01-01', 4.6, 3.8, 80], ['2027-06-01', 3.2, 3.8, -60]]);
  assert.notEqual(rows[0].address, rows[1].address);
});

test('Pendle rejects missing rates, invalid dates and expired markets', () => {
  for (const invalid of [{impliedApy:null}, {underlyingApy:Infinity}, {expiry:'abc'},
    {expiry:'2025-01-01T00:00:00.000Z'}]) {
    const d = sample('pendle');
    Object.assign(d.data.markets[0], invalid);
    assert.throws(() => parse(d, 'pendle'));
  }
});

test('rejects partial, stale, future, misidentified and duplicate data', () => {
  for (const edit of [
    d => d.data.network = 'ethereum', d => d.state = 'partial', d => d.freshness = 'stale',
    d => d.pagination = {next:'page2'}, d => d.data.total = 3, d => d.data.nextCursor = 'more',
    d => d.data.markets[0].address = d.data.markets[1].address,
    d => d.data.markets[1].address = 'invalid', d => d.data.markets[1].updatedAt -= 300001,
    d => d.observedAt += 300001, d => d.observedAt += 0.5,
    d => d.observedAt += 40000, d => d.resource = 'pendle.markets', d => d.data.markets = []
  ]) {
    const d = sample('gmx'), now = d.observedAt;
    edit(d);
    assert.throws(() => readSnapshot('gmx', d, now));
  }
});

test('discovery and layout expose exactly two working widgets with no network in demo', async t => {
  const call = await local(t, {demo:true, load:() => assert.fail('offline')});
  const widgets = await (await call('/widgets.json')).json();
  const apps = await (await call('/apps.json')).json();
  const layout = apps[0].tabs.markets.layout;
  assert.equal(apps.length, 1);
  assert.equal(Object.keys(widgets).length, 2);
  assert.deepEqual(layout.map(item => item.i), Object.keys(widgets));
  for (const {i} of layout) {
    const widget = widgets[i], path = '/' + widget.endpoint;
    assert.equal(widget.raw, true);
    assert.equal(widget.type, 'html');
    assert.equal((await call(path, {method:'OPTIONS'})).status, 204);
    const raw = await (await call(path + '?raw=true')).json();
    assert.equal(raw.length, 2);
    assert.ok(raw.every(r => r.synthetic));
    const rendered = await (await call(path + '?theme=light')).text();
    assert.match(rendered, /Synthetic demo/);
    assert.match(rendered, /color-scheme:light/);
    assert.equal(rendered.split('scope="row"').length - 1, raw.length);
  }
});

test('unknown paths, arbitrary sources, writes and cross-origin reads are refused', async t => {
  const call = await local(t, {demo:true});
  await assert.rejects(fetchMarket('https://example.org'));
  assert.equal((await call('/other', {method:'OPTIONS'})).status, 404);
  assert.equal((await call('/constructor')).status, 404);
  assert.equal((await call('/gmx', {method:'POST'})).status, 405);
  assert.equal((await call('/pendle', {headers:{origin:'https://example.org'}})).status, 403);
  const origin = 'http://localhost:3000';
  const preflight = await call('/gmx', {method:'OPTIONS', headers:{origin}});
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
});

test('coalesces reads, escapes labels and cannot switch a source via URL', async t => {
  let n = 0;
  const call = await local(t, {load: async id => {
    n++;
    assert.equal(id, 'gmx');
    const d = sample('gmx');
    d.observedAt = Date.now();
    for (const m of d.data.markets) m.updatedAt = d.observedAt;
    d.data.markets[0].symbol = '<script>alert(1)</script>';
    return d;
  }});
  const [html, raw] = await Promise.all([call('/gmx?url=other'), call('/gmx?raw=true')]);
  const page = await html.text();
  assert.match(page, /&lt;script&gt;/);
  assert.doesNotMatch(page, /<script>/);
  assert.equal((await raw.json()).length, 2);
  assert.equal(n, 1);
});

test('a failed live source never falls back to synthetic data or leaks the error', async t => {
  const call = await local(t, {load:async () => { throw new Error('private detail'); }});
  const reply = await call('/gmx');
  assert.equal(reply.status, 503);
  assert.doesNotMatch(await reply.text(), /private detail|Example A/);
});

test('incomplete or stale flags override an available snapshot at any level', () => {
  for (const id of ['gmx', 'pendle']) {
    for (const edit of [
      d => d.stale = true, d => d.partial = true, d => d.data.partial = true,
      d => d.data.isPartial = true, d => d.data.stale = true,
      d => d.data.markets[0].stale = true, d => d.data.markets[1].available = false,
      d => d.data.markets[0].freshness = 'stale', d => d.data.status = 'partial',
      d => d.data.markets[1].state = 'unavailable', d => d.data.degraded = true,
      d => d.data.pagination = {next:'2'}, d => d.data.hasMore = true,
      d => d.pagination = {nextCursor:'2'}, d => d.pagination = {hasMore:true}
    ]) {
      const d = sample(id);
      edit(d);
      assert.throws(() => parse(d, id));
    }
  }
});

test('both live widget views suppress a flagged partial feed', async t => {
  const call = await local(t, {load: id => {
    const d = sample(id);
    d.observedAt = Date.now();
    for (const m of d.data.markets) m.updatedAt = d.observedAt;
    d.data.isPartial = true;
    return d;
  }});
  for (const path of ['/gmx', '/gmx?raw=true']) {
    const res = await call(path);
    assert.equal(res.status, 503);
    assert.doesNotMatch(await res.text(), /Example A/);
  }
});
