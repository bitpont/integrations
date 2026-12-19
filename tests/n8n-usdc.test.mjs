import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const file = new URL('../examples/Bitpont-n8n-USDC.json', import.meta.url);
const workflow = JSON.parse(readFileSync(file, 'utf8'));
const actions = workflow.nodes.filter(n => n.type !== 'n8n-nodes-base.stickyNote');
const [, choose, validate, request, check] = actions;

function run(node, inputs, selected) {
  const scope = {
    $input: { all: () => inputs.map(json => ({ json })) },
    $: name => {
      assert.equal(name, validate.name);
      return { first: () => ({ json: selected }) };
    }
  };
  const rows = runInNewContext('(() => {\n' + node.parameters.jsCode + '\n})()', scope, {
    timeout: 1000, contextCodeGeneration: { strings: false, wasm: false }
  });
  assert.equal(rows.length, 1);
  return rows[0].json;
}

const arc = { chainId: 'evm:5042', address: '0x3600000000000000000000000000000000000000',
  symbol: 'USDC', decimals: 6, isNative: false };
const gas = { ...arc, address: '0x' + '0'.repeat(40), decimals: 18, isNative: true };
const select = chainId => run(validate, [{ chainId }]);
const response = tokens => ({ resource: 'bridge.tokens', state: 'partial',
  freshness: 'unknown', observedAt: null, servedAt: 1797689881953,
  data: { isPartial: true, tokens } });

test('USDC lookup sends one manual request to a fixed Bitpont endpoint', () => {
  assert.equal(workflow.active, false);
  assert.deepEqual(workflow.pinData, {});
  assert.ok(workflow.nodes.every(n => !n.credentials && !n.retryOnFail && !n.continueOnFail));
  assert.deepEqual(actions.map(n => n.type), ['manualTrigger', 'set', 'code', 'httpRequest', 'code']
    .map(type => 'n8n-nodes-base.' + type));
  assert.deepEqual(workflow.connections, Object.fromEntries(actions.slice(0, -1).map((node, i) =>
    [node.name, { main: [[{ node: actions[i + 1].name, type: 'main', index: 0 }]] }])));
  const [field] = choose.parameters.assignments.assignments;
  assert.equal(field.name, 'chainId');
  assert.equal(field.value, arc.chainId);
  assert.deepEqual(request.parameters, {
    method: 'GET', url: 'https://www.bitpont.com/api/v1/read/bridge.tokens',
    authentication: 'none', sendQuery: true,
    queryParameters: { parameters: [
      { name: 'q', value: 'USDC' }, { name: 'chainId', value: '={{ $json.chainId }}' }
    ] },
    options: { redirect: { redirect: { followRedirects: false } }, timeout: 20000 }
  });
});

test('each supported network selects a distinct reference, other input stops before HTTP', () => {
  const ids = [5042, 42161, 81224, 999, 9745, 480, 196].map(id => 'evm:' + id);
  const addresses = ids.map(chainId => {
    const row = select(chainId);
    assert.equal(row.chainId, chainId);
    assert.match(row.address, /^0x[0-9a-f]{40}$/);
    return row.address;
  });
  assert.equal(new Set(addresses).size, ids.length);
  assert.throws(() => select('evm:5042&q=ETH'));
  assert.throws(() => select('evm:1'));
  assert.throws(() => run(validate, [arc, arc]));
});

test('Arc returns only the ERC-20 identity and preserves uncertainty', () => {
  const impostor = { ...arc, address: '0x' + '1'.repeat(40), isVerified: true };
  const source = response([gas, impostor, arc]);
  const result = run(check, [source], select(arc.chainId));
  for (const [k, v] of Object.entries(arc)) assert.equal(result[k], v);
  for (const key of ['state', 'servedAt', 'observedAt', 'freshness']) {
    assert.equal(result[key], source[key]);
  }
  assert.equal(result.partial, true);
  assert.equal(result.networkUrl, 'https://www.bitpont.com/bridge/networks/evm-5042/');
});

test('a different chain, invalid metadata, unavailable data or ambiguous match stops the flow', () => {
  const selected = select(arc.chainId);
  for (const tokens of [[], [gas], [arc, arc], [arc, { ...arc, decimals: 18 }],
    [{ ...arc, chainId: 'evm:196' }], [{ ...arc, symbol: 'USDC.e' }],
    [{ ...arc, decimals: '6' }], [{ ...arc, isNative: true }]]) {
    assert.throws(() => run(check, [response(tokens)], selected));
  }
  assert.throws(() => run(check, [{ ...response([arc]), state: 'unavailable' }], selected));
  assert.throws(() => run(check, [response([arc]), response([arc])], selected));
});
