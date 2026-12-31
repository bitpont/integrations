import { Challenge } from 'mppx';
import { JSDOM } from 'jsdom';
import { setTimeout as sleep } from 'node:timers/promises';
import { mountSolanaCharge, solanaChargeOrder } from './solana-mpp.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getAddressDecoder } from '@solana/kit';
import { AccountState, TOKEN_PROGRAM_ADDRESS, findAssociatedTokenPda, getTokenEncoder } from '@solana-program/token';
import { solanaWalletReader } from './solana-wallet.mjs';
import { solanaPayOrder } from './solana-pay.mjs';
import { fundingOptions, parseFundingOrder, reviewUsdcSource } from './funding.mjs';

const system = '1'.repeat(32);
const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const network = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const polygon = '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359';
const accountId = 'local-session';

function fixture({ panel = false } = {}) {
  const publicKey = new Uint8Array(32).fill(10);
  const payer = getAddressDecoder().decode(publicKey);
  const recipient = getAddressDecoder().decode(new Uint8Array(32).fill(11));
  const account = { publicKey, address: payer, chains: ['solana:mainnet'] };
  const controller = new AbortController();
  const expiresAt = Date.now() + 60000;
  const order = solanaPayOrder('solana:' + recipient + '?amount=25&spl-token=' + mint,
    { accountId, network, recipient, asset: mint, amount: '25000000', expiresAt });
  const state = {
    genesis: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
    token: { owner: payer, mint, state: AccountState.Initialized, amount: 18000000n,
      delegate: null, isNative: null, delegatedAmount: 0n, closeAuthority: null },
    sol: { owner: system, executable: false, lamports: 120000000n, data: ['', 'base64'] },
    program: TOKEN_PROGRAM_ADDRESS, calls: [], missing: false, truncated: false, afterRead: () => {}
  };
  const options = {
    order, selected: () => account, wallet: { accounts: [account] }, paymentReserve: 5000000n,
    source: { kind: 'swap', amount: 100000000n, swapReserve: 15000000n, expiresAt },
    rpc: {
      getGenesisHash: () => ({ send: async () => state.genesis }),
      getMultipleAccounts: (addresses, config) => ({ async send({ abortSignal }) {
        if (panel) assert.equal(abortSignal.aborted, false);
        else assert.equal(abortSignal, controller.signal);
        assert.deepEqual(config, { commitment: 'confirmed', encoding: 'base64' });
        state.calls.push(addresses);
        const data = Buffer.from(getTokenEncoder().encode(state.token)).toString('base64');
        state.afterRead();
        if (state.truncated) return { context: { slot: 1n }, value: [state.sol] };
        return { context: { slot: 1n }, value: [state.sol, state.missing ? null :
          { owner: state.program, executable: false, lamports: 2039280n, data: [data, 'base64'] }] };
      } })
    }
  };
  const review = async () => reviewUsdcSource(order, await solanaWalletReader(options)(controller.signal));
  return { state, options, payer, account, controller, review };
}

test('one confirmed read checks the payer and exact associated USDC account, with SOL reserved twice', async () => {
  const { state, review, payer } = fixture();
  const result = await review();
  const [ata] = await findAssociatedTokenPda({ owner: payer, mint, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  assert.deepEqual(state.calls, [[payer, ata]]);
  assert.equal(result.url, 'https://www.bitpont.com/swap/sol/usdc/#swap-workspace');
  assert.equal(result.missingUnits, '7000000');
  state.sol.lamports -= 1n;
  assert.equal((await review()).url, undefined);
  state.token.amount = 25000000n;
  assert.equal((await review()).state, 'covered');
});

test('rejects a network switch during the balance read, including a covered payment', async () => {
  for (const balance of [18000000n, 25000000n]) {
    const { state, review } = fixture();
    state.token.amount = balance;
    state.afterRead = () => { state.genesis = 'devnet'; };
    await assert.rejects(review(), /Expected Solana mainnet/);
  }
});

test('rechecks the destination after the asynchronous bridge source read', async () => {
  const { state, options, review } = fixture();
  const expiresAt = options.order.expiresAt;
  options.source = { kind: 'bridge', expiresAt, readBridgeInput: async () => {
    state.genesis = 'devnet';
    return { network: 'eip155:137', expiresAt };
  } };
  await assert.rejects(review(), /Expected Solana mainnet/);
});

test('a late genesis response cannot revive an aborted or disconnected account', async () => {
  for (const change of [f => f.controller.abort(), f => { f.options.wallet.accounts = []; }]) {
    const f = fixture();
    f.state.afterRead = () => {
      f.options.rpc.getGenesisHash = () => ({ async send({ abortSignal }) {
        assert.equal(abortSignal, f.controller.signal);
        change(f);
        return f.state.genesis;
      } });
    };
    await assert.rejects(f.review(), /Refresh the active wallet/);
  }
});

test('a first SOL swap requires known USDC account rent and a later balance check', async () => {
  const { options, state, review } = fixture();
  state.missing = true;
  options.source.accountRent = 2039280n;
  state.sol.lamports += options.source.accountRent;
  const first = await review();
  assert.equal(first.missingUnits, '25000000');
  assert.equal(first.url, 'https://www.bitpont.com/swap/sol/usdc/#swap-workspace');
  state.sol.lamports -= 1n;
  assert.equal((await review()).url, undefined);
  state.truncated = true;
  await assert.rejects(review(), /Check SOL and the USDC account/);
  state.truncated = false;
  state.missing = false;
  state.token.amount = 25000000n;
  assert.equal((await review()).state, 'covered');
});

test('a missing Solana account with unknown rent or an EVM source stays blocked', async () => {
  const { options, state, review } = fixture();
  state.missing = true;
  for (const rent of [undefined, 0n, -1n, '2039280']) {
    options.source.accountRent = rent;
    await assert.rejects(review(), /Check the payer USDC account/);
  }
  options.source = { kind: 'bridge', expiresAt: options.order.expiresAt,
    readBridgeInput: async () => assert.fail('Unexpected bridge read') };
  await assert.rejects(review(), /Check the payer USDC account/);
});

test('check the selected Polygon input only after a shortfall', async () => {
  const { options, state, review } = fixture();
  const input = {
    network: 'eip155:137', asset: polygon, amount: '10000000', expiresAt: Date.now() + 10000,
    usdc: { accountId, network: 'eip155:137', asset: polygon, units: '10000000' },
    gas: { accountId, network: 'eip155:137', asset: '0x' + '0'.repeat(40),
      units: '1000000000000000000', requiredUnits: '600000000000000000' }
  };
  let reads = 0;
  options.source = { kind: 'bridge', expiresAt: options.order.expiresAt,
    readBridgeInput: async () => { reads++; return input; } };
  state.token.amount = 25000000n;
  assert.equal((await review()).url, undefined);
  assert.equal(reads, 0);
  state.token.amount -= 1n;
  const result = await review();
  assert.equal(result.url, 'https://www.bitpont.com/bridge/polygon/usdc/solana/usdc/#bridgeTicket');
  assert.equal(result.validUntil, input.expiresAt);
  input.gas.units = '1';
  assert.equal((await review()).url, undefined);
  input.expiresAt = Date.now();
  await assert.rejects(review());
});

test('withholds funding on the wrong network, unverified balances, frozen tokens and expired sessions', async () => {
  for (const change of [
    f => { f.state.genesis = 'devnet'; },
    f => { f.state.missing = true; },
    f => { f.state.sol.lamports = 1n; },
    f => { f.state.sol.executable = true; },
    f => { f.state.sol.owner = mint; },
    f => { f.state.token.state = AccountState.Frozen; },
    f => { f.state.token.state = AccountState.Uninitialized; },
    f => { f.state.token.owner = mint; },
    f => { f.state.token.mint = system; },
    f => { f.state.program = system; },
    f => { f.account.chains = ['solana:devnet']; },
    f => { f.account.publicKey = new Uint8Array(32); },
    f => { f.options.order.expiresAt = Date.now(); },
    f => { f.options.source.expiresAt = Date.now(); },
    f => { f.state.afterRead = () => { f.options.wallet.accounts = []; }; },
    f => { f.state.afterRead = () => { f.controller.abort(); }; }
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(f.review(), /Check|Refresh|mainnet/);
  }
});

test('invalid input amounts or a different payment network do not create a reader', () => {
  const { options } = fixture();
  for (const amount of [0n, 1, '1', 1n << 64n]) {
    assert.equal(solanaWalletReader({ ...options, source: { ...options.source, amount } }), undefined);
  }
  assert.equal(solanaWalletReader({ ...options, paymentReserve: 0n }), undefined);
  assert.equal(solanaWalletReader({ ...options, order: { ...options.order, network: 'eip155:8453' } }), undefined);
});

test('use Binance-Peg USDC only as a checked input for a Solana USDC shortfall', async () => {
  const { options, state, review } = fixture();
  const bnb = { network: 'eip155:56', asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', decimals: 18 };
  const amount = '1000000000000000000000';
  const expiresAt = Date.now() + 15000;
  const input = {
    ...bnb, amount, expiresAt,
    usdc: { ...bnb, accountId, units: amount },
    gas: { accountId, network: bnb.network, asset: '0x' + '0'.repeat(40),
      units: '1000000000000000', requiredUnits: '1000000000000000', expiresAt: expiresAt - 1000 }
  };
  let reads = 0;
  let selected = input;
  options.source = { kind: 'bridge', expiresAt: options.order.expiresAt,
    readBridgeInput: async () => { reads++; return selected; } };
  const result = await review();
  assert.deepEqual(result, {
    state: 'shortfall', validUntil: input.gas.expiresAt, missingUnits: '7000000',
    label: 'Bridge Binance-Peg USDC from BNB Smart Chain to USDC on Solana',
    url: 'https://www.bitpont.com/bridge/evm-56/usdc/solana/usdc/#bridgeTicket'
  });
  assert.equal(parseFundingOrder({ ...options.order, ...bnb }, 'usdc'), undefined);
  assert.deepEqual(fundingOptions(bnb), []);
  assert.ok(!fundingOptions(options.order).some(o => o.from.network === bnb.network));

  const other = { network: 'eip155:137', asset: polygon };
  const checked = { ...options.order, ...other };
  const snapshot = { validUntil: expiresAt, usdc: { ...other, accountId, units: '1' }, source: input };
  assert.equal(reviewUsdcSource(checked, snapshot).url, 'https://www.bitpont.com/bridge/evm-56/usdc/polygon/usdc/#bridgeTicket');
  const noGas = { ...input, gas: { ...input.gas, units: '0' } };
  assert.equal(reviewUsdcSource(checked, { ...snapshot, source: noGas }).state, 'check-source');
  for (const change of [
    { decimals: undefined }, { decimals: 6 }, { asset: polygon }, { asset: input.gas.asset },
    { amount: '0' }, { amount: String(1n << 256n) }, { amount: String(BigInt(amount) + 1n) },
    { usdc: undefined }, { usdc: { ...input.usdc, accountId: 'other' } },
    { usdc: { ...input.usdc, decimals: 6 } }, { usdc: { ...input.usdc, asset: polygon } },
    { usdc: { ...input.usdc, network: other.network } }, { usdc: { ...input.usdc, expiresAt: 0 } },
    { gas: { ...input.gas, network: other.network } }, { gas: { ...input.gas, accountId: 'other' } },
    { gas: { ...input.gas, units: String(BigInt(input.gas.units) - 1n) } },
    { gas: { ...input.gas, asset: bnb.asset } }, { gas: { ...input.gas, requiredUnits: '0' } }
  ]) {
    selected = { ...input, ...change };
    assert.equal((await review()).url, undefined);
  }
  const before = reads;
  state.token.amount = 25000000n;
  assert.equal((await review()).state, 'covered');
  assert.equal(reads, before);
});

// HTTP 402 fixtures use the same Wallet Standard account and RPC bytes as Solana Pay.
function mpp(t) {
  const { options, state, account, controller } = fixture({ panel: true });
  const { window } = new JSDOM('<main></main>', { url: 'https://wallet.example/order/private' });
  const root = window.document.querySelector('main');
  const recipient = getAddressDecoder().decode(new Uint8Array(32).fill(11));
  const terms = { ...options.order, recipient, challengeId: 'approved-1', status: 'unpaid',
    resource: 'https://api.example.com/data?user=private' };
  const details = { network: 'mainnet', decimals: 6, tokenProgram: TOKEN_PROGRAM_ADDRESS };
  const request = { amount: terms.amount, currency: mint, recipient, methodDetails: details };
  const charge = { id: terms.challengeId, method: 'solana', intent: 'charge', realm: 'api.example.com',
    expires: new Date(terms.expiresAt).toISOString(), request };
  function response(challenges = [charge], overrides = {}) {
    const header = challenges.map(c => Challenge.serialize(Challenge.from(c))).join(', ');
    const result = new Response(null, { status: 402, headers: { 'WWW-Authenticate': header } });
    Object.defineProperties(result, { url: { value: overrides.url ?? terms.resource },
      redirected: { value: !!overrides.redirected } });
    return result;
  }
  let change;
  options.wallet.features = { 'standard:events': { on(event, listener) {
    assert.equal(event, 'change');
    change = listener;
    return () => { change = undefined; };
  } } };
  const mount = () => mountSolanaCharge(root, response(), terms, {
    ...options, signal: controller.signal, accountId, mobileWallet: 'phantom'
  });
  t.after(() => { controller.abort(); window.close(); });
  async function check() {
    root.querySelector('button').click();
    for (let i = 0; i < 100 && root.textContent.includes('Checking'); ++i) await sleep(5);
    assert.ok(!root.textContent.includes('Checking'));
    return root.querySelector('a')?.href;
  }
  return { root, account, state, options, response, terms, details, request, charge, mount, check,
    controller, listener: () => change };
}

test('MPP selects the approved charge and strips the URL, merchant and challenge metadata', t => {
  const { terms, charge, response, options } = mpp(t);
  const end = Date.now() + 10000;
  const selected = { ...charge, expires: new Date(end).toISOString() };
  const r = response([{ ...charge, id: 'alternative', method: 'tempo' }, selected]);
  assert.deepEqual(solanaChargeOrder(r, terms), { ...options.order, expiresAt: end });
  assert.equal(solanaChargeOrder(response([selected, selected]), terms), undefined);
  for (const change of [{ status: 'pending' }, { status: 'paid' }, { amount: '1' },
    { challengeId: 'other' }, { resource: 'https://api.example.com/data' }, { expiresAt: 0 },
    { accountId: '' }, { recipient: system }, { asset: polygon }]) {
    assert.equal(solanaChargeOrder(r, { ...terms, ...change }), undefined);
  }
  assert.equal(solanaChargeOrder(response([selected], { redirected: true }), terms), undefined);
  assert.equal(solanaChargeOrder(new Response(), terms), undefined);
});

test('MPP rejects incompatible methods, programs, networks, recipients and charge terms', t => {
  const { request, charge, response, terms, details } = mpp(t);
  for (const change of [
    { method: 'tempo' }, { intent: 'session' }, { intent: 'subscription' }, { realm: 'wrong.example' },
    { expires: new Date(0).toISOString() }, { expires: undefined },
    ...[{ amount: '25000001' }, { currency: 'sol' }, { recipient: system },
      ...[{ network: 'devnet' }, { network: undefined }, { decimals: 9 }, { tokenProgram: system },
        { splits: [{ amount: '1', recipient: system }] }, { feePayer: true }, { feePayerKey: system }]
        .map(fields => ({ methodDetails: { ...details, ...fields } }))
    ].map(fields => ({ request: { ...request, ...fields } }))
  ]) {
    assert.equal(solanaChargeOrder(response([{ ...charge, ...change }]), terms), undefined);
  }
  const bad = response();
  bad.headers.set('WWW-Authenticate', 'Payment id="broken"');
  assert.equal(solanaChargeOrder(bad, terms), undefined);
});

test('MPP checks balances only on demand and drops SOL funding on a wallet event', async t => {
  const { mount, state, check, listener, root } = mpp(t);
  assert.ok(mount());
  assert.equal(state.calls.length, 0);
  assert.equal(await check(), 'https://www.bitpont.com/swap/sol/usdc/#swap-workspace');
  assert.match(root.textContent, /7 USDC needed/);
  assert.match(root.textContent, /fees/);
  assert.match(root.textContent, /Phantom/);
  for (const a of root.querySelectorAll('a')) assert.doesNotMatch(a.href, /private|approved-1|25000000/);
  listener()({ accounts: [] });
  assert.equal(root.childElementCount, 0);
  assert.equal(listener(), undefined);
});

test('MPP can bridge a checked Polygon input only for an active shortfall', async t => {
  const { mount, options, state, check, root, controller, listener } = mpp(t);
  const expiresAt = Date.now() + 20000;
  const network = 'eip155:137';
  let reads = 0;
  options.source = { kind: 'bridge', expiresAt, readBridgeInput: async () => {
    reads++;
    return { network, asset: polygon, amount: '10000000', expiresAt,
      usdc: { accountId, network, asset: polygon, units: '10000000' },
      gas: { accountId, network, asset: '0x' + '0'.repeat(40), units: '100', requiredUnits: '50' } };
  } };
  assert.ok(mount());
  state.token.amount = 25000000n;
  assert.equal(await check(), undefined);
  assert.equal(reads, 0);
  state.token.amount--;
  assert.equal(await check(), 'https://www.bitpont.com/bridge/polygon/usdc/solana/usdc/#bridgeTicket');
  assert.equal(reads, 1);
  assert.doesNotMatch(root.textContent, /Phantom/);
  controller.abort();
  assert.equal(listener(), undefined);
  assert.equal(root.childElementCount, 0);
});

test('MPP cannot revive a charge cancelled during the RPC read', async t => {
  const { mount, state, check, root, controller, listener } = mpp(t);
  state.afterRead = () => controller.abort();
  assert.ok(mount());
  assert.equal(await check(), undefined);
  assert.equal(root.childElementCount, 0);
  assert.equal(listener(), undefined);
  assert.equal(mount(), undefined);
});

test('MPP rejects pending transfers and stale host state before any subscription or RPC', t => {
  const { terms, options, response, mount, state, listener, root } = mpp(t);
  const reply = response();
  const valid = solanaChargeOrder(reply, terms);
  assert.deepEqual(solanaChargeOrder(reply, { ...terms, pending: false }), valid);
  for (const change of [{ pending: true }, { pending: 'false' }, { pending: null },
    { chainId: 8453 }, { decimals: 18 }]) {
    assert.equal(solanaChargeOrder(reply, { ...terms, ...change }), undefined);
  }
  terms.pending = true;
  assert.equal(mount(), undefined);
  terms.pending = false;
  for (const guard of [() => false, () => 'yes', async () => true, () => { throw Error(); }]) {
    options.isCurrent = guard;
    assert.equal(mount(), undefined);
  }
  assert.equal(listener(), undefined);
  assert.equal(root.childElementCount, 0);
  assert.equal(state.calls.length, 0);
});

test('MPP discards stale shortfalls and coverage during a read even before host abort', async t => {
  for (const covered of [false, true]) {
    for (const change of [
      f => { f.terms.status = 'paid'; },
      f => { f.terms.pending = true; },
      f => { f.terms.amount = covered ? '26000000' : '18000000'; },
      f => { f.terms.challengeId = 'new'; },
      f => { f.terms.recipient = system; },
      f => { f.options.source.amount = 2n; }
    ]) {
      const f = mpp(t);
      if (covered) f.state.token.amount = 25000000n;
      f.state.afterRead = () => change(f);
      assert.ok(f.mount());
      assert.equal(await f.check(), undefined);
      assert.doesNotMatch(f.root.textContent, /balance covers|USDC needed/);
      assert.equal(f.state.calls.length, 1);
    }
  }
});

test('MPP stops before reading bridge input if the invoice changed on Solana', async t => {
  const f = mpp(t);
  let reads = 0;
  f.options.source = { kind: 'bridge', expiresAt: f.terms.expiresAt,
    readBridgeInput: async () => { reads++; } };
  f.state.afterRead = () => { f.terms.pending = true; };
  assert.ok(f.mount());
  assert.equal(await f.check(), undefined);
  assert.equal(reads, 0);
  f.terms.pending = false;
  assert.equal(await f.check(), undefined);
  assert.equal(f.state.calls.length, 1);
  assert.equal(reads, 0);
});

test('MPP checks the original response, payer and selection on direct and Phantom actions', async t => {
  for (const [type, mobile] of [['click', false], ['contextmenu', true], ['auxclick', false], ['dragstart', true]]) {
    for (const change of [
      f => { f.terms.expiresAt += 1000; },
      f => { f.terms.revision = 'replacement'; },
      f => { f.reply.headers.set('WWW-Authenticate', 'Payment id="changed"'); },
      f => { f.account.chains = ['solana:devnet']; },
      f => { f.options.source.swapReserve = 1000000000n; },
      f => { f.current = false; }
    ]) {
      const f = mpp(t);
      f.current = true;
      f.reply = f.response();
      assert.ok(mountSolanaCharge(f.root, f.reply, f.terms, {
        ...f.options, signal: f.controller.signal, accountId,
        mobileWallet: 'phantom', isCurrent: () => f.current
      }));
      assert.ok(await f.check());
      const a = f.root.querySelector(mobile ? 'a[href^="https://phantom.com/"]' : 'a');
      assert.ok(a);
      change(f);
      const event = new f.root.ownerDocument.defaultView.Event(type, { bubbles: true, cancelable: true });
      assert.equal(a.dispatchEvent(event), false);
      assert.equal(f.root.querySelector('a'), null);
      assert.equal(f.state.calls.length, 1);
    }
  }
});

test('MPP keeps a Polygon bridge tied to the selected USDC contract and input amount', async t => {
  const market = 'https://www.bitpont.com/bridge/polygon/usdc/solana/usdc/#bridgeTicket';
  const network = 'eip155:137';
  const selection = { network, asset: polygon, decimals: 6, amount: '10000000' };
  const eth = { network: 'eip155:1', asset: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' };
  for (const change of [{}, eth, { amount: '9000000' }, { decimals: 18 },
    { asset: '0x' + '0'.repeat(40) }, { chainId: 1 }]) {
    const f = mpp(t);
    const expiresAt = f.terms.expiresAt;
    const token = { ...selection, ...change };
    const source = f.options.source = { ...selection, kind: 'bridge', expiresAt,
      readBridgeInput: async () => ({ ...token, expiresAt,
        usdc: { ...token, accountId, units: '12000000' },
        gas: { accountId, network: token.network, asset: '0x' + '0'.repeat(40),
          units: '10000000000000000', requiredUnits: '50000000000000' } }) };
    assert.ok(f.mount());
    if (Object.keys(change).length) {
      assert.equal(await f.check(), undefined);
      continue;
    }
    assert.equal(await f.check(), market);
    const link = f.root.querySelector('a');
    source.network = eth.network;
    const event = new f.root.ownerDocument.defaultView.Event('click', { bubbles: true, cancelable: true });
    assert.equal(link.dispatchEvent(event), false);
    assert.equal(f.root.querySelector('a'), null);
  }
});

test('MPP rejects a payment update during wallet selection and handles missing local data', t => {
  for (const change of [
    f => { f.terms.pending = true; },
    f => { f.terms.amount = '18000000'; },
    f => { f.options.source.amount = 2n; },
    () => { throw Error('Wallet unavailable'); }
  ]) {
    const f = mpp(t);
    let first = true;
    f.options.selected = () => {
      if (first) {
        first = false;
        change(f);
      }
      return f.account;
    };
    assert.equal(f.mount(), undefined);
    assert.equal(f.listener(), undefined);
    assert.equal(f.state.calls.length, 0);
  }
  const f = mpp(t);
  Object.defineProperty(f.options.source, 'swapReserve', { get() { throw Error('Estimate unavailable'); } });
  assert.equal(f.mount(), undefined);
  assert.equal(f.listener(), undefined);
});

test('MPP rejects a different local account or a stale wallet before reading balances', t => {
  const { root, response, terms, options, state, controller, mount, account } = mpp(t);
  const mismatch = { ...options, signal: controller.signal, accountId: 'other' };
  assert.equal(mountSolanaCharge(root, response(), terms, mismatch), undefined);
  options.wallet.accounts = [];
  assert.equal(mount(), undefined);
  options.wallet.accounts = [account];
  let removed = 0;
  options.wallet.features['standard:events'].on = (_, notify) => {
    notify({ accounts: [] });
    return () => { removed++; };
  };
  assert.equal(mount(), undefined);
  assert.equal(removed, 1);
  assert.equal(state.calls.length, 0);
  assert.equal(root.childElementCount, 0);
});

test('skip RPC and bridge reads after the host withdraws a Solana Pay review', async () => {
  for (const check of [() => false, () => 'yes', () => { throw Error('Checkout unavailable'); }]) {
    const { state, options, review } = fixture();
    let genesisReads = 0;
    options.rpc.getGenesisHash = () => ({ send: async () => { genesisReads++; return state.genesis; } });
    options.isCurrent = check;
    await assert.rejects(review());
    assert.equal(genesisReads, 0);
    assert.equal(state.calls.length, 0);
  }
  for (const stage of ['balance', 'bridge']) {
    const { state, options, review } = fixture();
    let current = true;
    let bridgeReads = 0;
    const expiresAt = options.order.expiresAt;
    options.isCurrent = () => current;
    state.afterRead = () => { if (stage === 'balance') current = false; };
    options.source = { kind: 'bridge', expiresAt, readBridgeInput: async () => {
      bridgeReads++;
      current = false;
      return { network: 'eip155:137', expiresAt };
    } };
    await assert.rejects(review(), /Refresh the invoice/);
    assert.equal(state.calls.length, 1);
    assert.equal(bridgeReads, stage === 'balance' ? 0 : 1);
  }
});
