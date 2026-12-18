// One listener per process. Mount at the root with an unconsumed Node HTTP request.
import {makeQuote, routes} from '../core/routes.mjs';
import {requestQuote} from '../core/quote.mjs';

const MAX_BYTES = 2048;
const WINDOW = 60_000;
const LIMIT = 20;
const PARALLEL = 2;

function send(res, status, value, headers = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...headers
  });
  res.end(JSON.stringify(value));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let count = 0;
    const chunks = [];
    const timeout = setTimeout(() => finish(408), 5000);
    function onData(chunk) {
      count += chunk.length;
      if (count > MAX_BYTES) return finish(413);
      chunks.push(chunk);
    }
    function onEnd() { finish(0); }
    function onError() { finish(400); }
    function finish(code) {
      clearTimeout(timeout);
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onError);
      if (code) {
        req.pause();
        reject(code);
      } else {
        resolve(Buffer.concat(chunks));
      }
    }
    req.on('data', onData);
    req.once('end', onEnd);
    req.once('error', onError);
    req.once('aborted', onError);
  });
}

function parseInput(bytes) {
  const text = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
  const input = JSON.parse(text);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error();
  const keys = Object.keys(input);
  const {id, quantity, slippageBps, wallet} = input;
  const withWallet = Object.hasOwn(input,'wallet');
  const fields = withWallet ? ['id','quantity','slippageBps','wallet'] : ['id','quantity','slippageBps'];
  if (keys.length !== fields.length || !fields.every(k => Object.hasOwn(input,k))) throw Error();
  // Only scalar fields are valid here. Reject repeated keys, including escaped spellings.
  if ((text.match(/"(?:[^"\\]|\\.)*"\s*:/g) || []).length !== fields.length) throw Error();
  if (typeof id !== 'string' || typeof quantity !== 'string' || !Number.isInteger(slippageBps) ||
      (withWallet && (typeof wallet !== 'string' || !wallet))) throw Error();
  const legacy = routes.find(m => m.id === id);
  if (legacy) {
    if (withWallet !== (legacy.kind === 'swap' && legacy.from.chain.startsWith('evm:'))) throw Error();
    makeQuote(id, quantity, slippageBps, wallet);
    return {input, legacy:true};
  }
  // Only check the envelope here. A full catalogue lookup must acquire a rate-limit slot.
  const parts = id.split('~');
  if (parts.length !== (parts[0] === 's' ? 4 : parts[0] === 'b' ? 5 : 0) ||
      parts.some(p => !p || /\s/.test(p)) || (parts[0] === 'b' && withWallet)) throw Error();
  return {input, legacy:false};
}

function waitMilliseconds(value) {
  if (typeof value !== 'string') return 0;
  if (/^\d{1,9}$/.test(value)) return Number(value) * 1000;
  if (!/^[A-Za-z]{3}, \d\d [A-Za-z]{3} \d{4} \d\d:\d\d:\d\d GMT$/.test(value)) return 0;
  return Math.max(0, Date.parse(value) - Date.now()) || 0;
}

export function createRelay({origin, transport = fetch}) {
  const site = new URL(origin);
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(site.hostname);
  if (site.origin !== origin || (site.protocol !== 'https:' && !(loopback && site.protocol === 'http:')))
    throw Error('Use an exact HTTPS origin without a trailing slash. Loopback HTTP is allowed.');
  if (typeof transport !== 'function') throw TypeError('Expected a fetch-compatible transport.');
  let busy = 0;
  const started = [];
  let blockedUntil = 0;
  return async function relay(req, res) {
    const fail = (status, error, headers = {}) => send(res, status, {error},
      req.complete ? headers : {Connection:'close', ...headers});
    if (req.url !== '/bitpont/quote') return fail(404, 'not_found');
    if (req.method !== 'POST') return fail(405, 'post_required', {Allow:'POST'});
    const h = req.headers;
    if (h.host?.toLowerCase() !== site.host || h.origin !== origin ||
        (h['sec-fetch-site'] !== undefined && h['sec-fetch-site'] !== 'same-origin') ||
        req.headersDistinct.origin?.length !== 1 || req.headersDistinct.host?.length !== 1)
      return fail(403, 'origin_denied');
    if (req.headersDistinct['content-type']?.length !== 1 || h['content-encoding'] !== undefined ||
        !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h['content-type']))
      return fail(415, 'json_required');
    if (Number(h['content-length']) > MAX_BYTES) return fail(413, 'body_too_large');
    let bytes, input, legacy;
    try { bytes = await readBody(req); }
    catch (code) {
      if (code === 413) return fail(413, 'body_too_large');
      if (code === 408) return fail(408, 'body_timeout');
      return fail(400, 'invalid_body');
    }
    try { ({input, legacy} = parseInput(bytes)); } catch { return fail(400, 'invalid_quote_request'); }
    const now = Date.now();
    while (started.length && started[0] <= now - WINDOW) started.shift();
    const available = Math.max(blockedUntil, started.length >= LIMIT ? started[0]+WINDOW : 0);
    if (busy >= PARALLEL || available > now)
      return fail(429, 'rate_limited', {'Retry-After': Math.max(1, Math.ceil((available-now)/1000))});
    if (res.destroyed) return;
    started.push(now);
    busy++;
    const abort = new AbortController();
    const close = () => abort.abort();
    res.once('close', close);
    const deadline = AbortSignal.timeout(27_000);
    const limitedFetch = (url, opts={}) => transport(url, {...opts, signal: AbortSignal.any(
      [abort.signal, deadline, opts.signal].filter(Boolean)
    )});
    const {id, quantity, slippageBps, wallet} = input;
    try {
      if (legacy) {
        const quote = await requestQuote(id, quantity, slippageBps, wallet, limitedFetch);
        return send(res, 200, {id, quantity, slippageBps, quote});
      }
      const [{resolveMarket}, {quoteInput, quoteMarket, acceptsWallet, needsWallet}] =
        await Promise.all([import('../core/catalogue.mjs'), import('../core/market-quote.mjs')]);
      let route;
      try {
        route = await resolveMarket(id);
        if (route.id !== id || route.kind !== (id.startsWith('s~') ? 'swap' : 'bridge') ||
            (wallet !== undefined ? !acceptsWallet(route) : needsWallet(route))) throw Error();
        quoteInput(route, quantity, slippageBps, wallet);
      } catch {
        return fail(400, 'invalid_quote_request');
      }
      if (abort.signal.aborted || res.destroyed) return;
      deadline.throwIfAborted();
      const view = await quoteMarket(route, quantity, slippageBps, wallet, limitedFetch);
      send(res, 200, {id, quantity, slippageBps, view});
    } catch (err) {
      const limited = err?.status === 429 || err?.message === 'Quote unavailable. HTTP 429';
      const wait = waitMilliseconds(err?.retryAfter) || (limited ? WINDOW : 0);
      if (wait) blockedUntil = Math.max(blockedUntil, Date.now()+wait);
      const headers = wait ? {'Retry-After': Math.ceil(wait/1000)} : {};
      if (deadline.aborted || err?.name === 'TimeoutError') return fail(504, 'quote_timeout', headers);
      fail(limited ? 429 : 502, limited ? 'rate_limited' : 'quote_unavailable', headers);
    } finally {
      res.off('close', close);
      busy--;
    }
  };
}
