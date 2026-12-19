import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = new URL('../examples/Bitpont-n8n-Swap-Quote.json', import.meta.url);
const workflow = JSON.parse(readFileSync(file, 'utf8'));
const actions = workflow.nodes.filter(node => node.type !== 'n8n-nodes-base.stickyNote');
const [trigger, request] = actions;

test('n8n example runs once by hand with no credentials, schedule or pinned results', () => {
  assert.equal(workflow.active, false);
  assert.deepEqual(workflow.pinData, {});
  assert.deepEqual(actions.map(n => n.type), [
    'n8n-nodes-base.manualTrigger', 'n8n-nodes-base.httpRequest'
  ]);
  assert.ok(workflow.nodes.every(node => !node.credentials && !node.retryOnFail));
  assert.deepEqual(workflow.connections, {
    [trigger.name]: { main: [[{ node: request.name, type: 'main', index: 0 }]] }
  });
});

test('n8n requests a fixed SOL to USDC estimate with redirects disabled', () => {
  const { jsonBody, ...params } = request.parameters;
  assert.deepEqual(params, {
    method: 'POST',
    url: 'https://www.bitpont.com/api/v1/agent/swap/network-quote',
    authentication: 'none',
    sendBody: true,
    contentType: 'json',
    specifyBody: 'json',
    options: { redirect: { redirect: { followRedirects: false } }, timeout: 20000 }
  });
  assert.deepEqual(JSON.parse(jsonBody), {
    network: 'solana',
    from: 'So11111111111111111111111111111111111111112',
    to: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    amount: '0.1',
    slippageBps: 50
  });
});
