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

function fixture() {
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
        assert.equal(abortSignal, controller.signal);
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
  assert.equal(reviewUsdcSource(checked, snapshot).state, 'check-source');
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
