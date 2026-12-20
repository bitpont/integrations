import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const file = new URL('../examples/Bitpont-n8n-Swap-Quote.json', import.meta.url);
const workflow = JSON.parse(readFileSync(file, 'utf8'));
const actions = workflow.nodes.filter(node => node.type !== 'n8n-nodes-base.stickyNote');
const [trigger, clock, request, review] = actions;

test('n8n example runs once by hand with no credentials, schedule or pinned results', () => {
  assert.equal(workflow.active, false);
  assert.deepEqual(workflow.pinData, {});
  assert.deepEqual(actions.map(n => n.type), [
    'n8n-nodes-base.manualTrigger', 'n8n-nodes-base.set',
    'n8n-nodes-base.httpRequest', 'n8n-nodes-base.code'
  ]);
  assert.ok(workflow.nodes.every(node => !node.credentials && !node.retryOnFail && !node.continueOnFail));
  assert.deepEqual(workflow.connections, {
    [trigger.name]: { main: [[{ node: clock.name, type: 'main', index: 0 }]] },
    [clock.name]: { main: [[{ node: request.name, type: 'main', index: 0 }]] },
    [request.name]: { main: [[{ node: review.name, type: 'main', index: 0 }]] }
  });
});

test('n8n requests a fixed SOL to USDC estimate with redirects disabled', () => {
  assert.equal(request.typeVersion, 4.2);
  const { jsonBody, ...params } = request.parameters;
  assert.deepEqual(params, {
    method: 'POST',
    url: 'https://www.bitpont.com/api/v1/agent/swap/network-quote',
    authentication: 'none',
    sendBody: true,
    contentType: 'json',
    specifyBody: 'json',
    options: {
      redirect: { redirect: { followRedirects: false } },
      response: { response: { fullResponse: true, responseFormat: 'json' } },
      timeout: 20000
    }
  });
  assert.deepEqual(JSON.parse(jsonBody), {
    network: 'solana',
    from: 'So11111111111111111111111111111111111111112',
    to: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    amount: '0.1',
    slippageBps: 50
  });
});

const fixture = JSON.parse(readFileSync(new URL('fixtures.json', import.meta.url), 'utf8'));
const now = 1800000000000;
const quote = () => ({ ...structuredClone(fixture['swap-sol-usdc'].data), amount: '100000000' });
function response(q = quote()) {
  return { resource: 'agent.swapNetworkQuote', requestId: 'fixture-id', state: 'available', servedAt: now - 100, data: {
    network: 'solana', operation: 'solQuote', steps: { quote: 'solQuote' }, workspace: '/swap/sol/usdc/',
    amountBaseUnits: q.amount, quote: q
  } };
}

function format(body, { startedAt = now - 200, jsonBody = request.parameters.jsonBody,
  http = { statusCode: 200, statusMessage: 'OK', headers: { 'x-example': 'private-header' } } } = {}) {
  const inputs = Array.isArray(body) ? body : [body];
  const scope = {
    Date: class extends Date { static now() { return now; } },
    $input: { all: () => inputs.map(value => ({ json: http ? { ...http, body: value } : value })), params: { jsonBody } },
    $: name => {
      assert.equal(name, clock.name);
      return { first: () => ({ json: { startedAt } }) };
    }
  };
  const rows = runInNewContext('(() => {\n' + review.parameters.jsCode + '\n})()', scope, {
    timeout: 1000, contextCodeGeneration: { strings: false, wasm: false }
  });
  assert.equal(rows.length, 1);
  return rows[0].json;
}

function rejects(body, config) {
  const result = format(body, config);
  assert.equal(result.status, 'unavailable');
  assert.deepEqual(Object.keys(result).sort(), ['reason', 'status']);
}

test('the timestamp stays local and the formatter has no second request or wallet action', () => {
  const fields = clock.parameters.assignments.assignments;
  assert.equal(fields.length, 1);
  assert.equal(fields[0].name, 'startedAt');
  assert.equal(fields[0].type, 'number');
  assert.equal(fields[0].value, '={{ $now.toMillis() }}');
  assert.equal(review.parameters.mode, 'runOnceForAllItems');
  assert.equal(review.parameters.language, 'javaScript');
  assert.doesNotMatch(review.parameters.jsCode, /\b(?:fetch|require|import|process|httpRequest|signTransaction|sendTransaction)\b/);
});

test('one quote shows exact output units, minimum, fee, deadline and a fixed review URL', () => {
  const row = format(response());
  assert.equal(row.status, 'estimate');
  assert.equal(row.inputSOL, '0.1');
  assert.equal(row.estimatedUSDC, '55.805164');
  assert.equal(row.minimumUSDC, '55.526139');
  assert.equal(row.quotedBitpontFee, '0.224117 USDC');
  assert.equal(row.quotedBitpontRate, '0.40%');
  assert.equal(row.reviewByUTC, new Date(now + 19800).toISOString());
  assert.equal(row.reviewUrl, 'https://www.bitpont.com/swap/sol/usdc/');
  assert.match(row.note, /No fee collected/);
  assert.doesNotMatch(JSON.stringify(row), /recipient|account|mint|walletAddress|private-header|fixture-id/i);
});

test('only an HTTP 200 response with a parsed quote body can display amounts', () => {
  for (const statusCode of [undefined, null, '200', 201, 204, 206, 302, 429, 500]) {
    rejects(response(), { http: { statusCode } });
  }
  rejects(response(), { http: null });
  rejects(JSON.stringify(response()));
  rejects(undefined);
});

test('an available quote must identify the request, resource and operation step', () => {
  const body = response();
  for (const change of [{ resource: undefined }, { resource: 'agent.solQuote' }, { state: undefined },
    { requestId: undefined }, { requestId: ' ' }, { requestId: 7 }, { servedAt: undefined }]) {
    rejects({ ...body, ...change });
  }
  for (const steps of [undefined, null, {}, { quote: 'tronQuote' }]) {
    rejects({ ...body, data: { ...body.data, steps } });
  }
});

test('the SOL minimum can round down to a USDC unit only once', () => {
  const q = quote();
  q.minOut = '55526138';
  assert.equal(format(response(q)).minimumUSDC, '55.526138');
  q.minOut = '55526137';
  rejects(response(q));
});

test('edited decimal input, SOL fee and the earlier expiry are respected', () => {
  const q = quote();
  q.amount = '1000000250';
  q.expiresAt = now + 800;
  Object.assign(q.fee, { side: 'input', mint: q.inputMint, amount: '4000001',
    account: 'B3HiHN6tDz2frTVYCn29fcS8n1qV1jmR3Q27PPhvqrzh' });
  const body = response(q);
  body.data.workspace = 'https://www.bitpont.com/swap/sol/usdc/';
  const jsonBody = JSON.stringify({ ...JSON.parse(request.parameters.jsonBody), amount: '1.000000250' });
  const row = format(body, { jsonBody });
  assert.equal(row.inputSOL, '1.00000025');
  assert.equal(row.quotedBitpontFee, '0.004000001 SOL');
  assert.equal(row.reviewByUTC, new Date(q.expiresAt).toISOString());
  rejects(body);
  q.fee.account = 'A'.repeat(44);
  rejects(body, { jsonBody });
});

test('wrong markets, multiple responses, stale results and incomplete quotes hide all figures', () => {
  const body = response();
  for (const raw of [[], [body, body], {}, null, { state: 'pending' }]) rejects(raw);
  for (const delta of [{ state: 'partial' }, { stale: true }, { servedAt: now - 20000 },
    { servedAt: now + 1 }, { servedAt: 'bad' }, { expiresAt: now }]) rejects({ ...body, ...delta });
  for (const delta of [{ operation: 'other' }, { network: 'base' }, { workspace: '/swap/' },
    { amountBaseUnits: '42' }, { steps: { quote: 'other' } }, { freshness: 'stale' }]) {
    rejects({ ...body, data: { ...body.data, ...delta } });
  }
  for (const startedAt of [now - 20000, now + 1, null]) rejects(body, { startedAt });
  for (const jsonBody of ['{}', 'bad', request.parameters.jsonBody.replace('0.1', '0.1000000001')]) {
    rejects(body, { jsonBody });
  }
});

test('unsafe submissions, mint, fee, slippage and amount discrepancies never yield a partial estimate', () => {
  for (const delta of [{ submitted: true }, { submitted: undefined }, { executable: true },
    { status: 'pending' }, { degraded: true }, { expiresAt: now }, { network: 'base' },
    { amount: '100000001' }, { inputMint: 'other' }, { outputMint: 'other' }, { slippageBps: 51 },
    { minOut: '5552613' }, { minOut: '55805165' }, { outAmount: '0' }, { minOut: 1 },
    { fee: null }, { feeReady: false }]) rejects(response({ ...quote(), ...delta }));
  for (const delta of [{ bps: 41 }, { feeBps: 0 }, { mint: 'other' }, { recipient: 'other' },
    { account: 'A'.repeat(44) }, { side: 'input' }, { side: 'unknown' }, { amount: '224115' },
    { amount: '1e6' }, { collectionAccountState: 'pending' }]) {
    const q = quote();
    Object.assign(q.fee, delta);
    rejects(response(q));
  }
});

test('unverified fee sources, error envelopes and out-of-range Solana output stay hidden', () => {
  for (const layer of ['body', 'data', 'quote']) {
    const body = response();
    ({ body, data: body.data, quote: body.data.quote })[layer].error = 'untrusted';
    rejects(body);
  }
  for (const source of [undefined, 'input-estimate']) {
    const q = quote();
    q.fee.amountSource = source;
    rejects(response(q));
  }
  const q = quote();
  q.fee.amountSource = 'output-estimate';
  assert.equal(format(response(q)).status, 'estimate');
  q.outAmount = q.minOut = String(1n << 64n);
  q.fee.amount = String((1n << 64n) * 40n / 9960n);
  rejects(response(q));
});
