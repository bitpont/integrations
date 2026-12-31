// Optional Wallet Standard reader for a verified, unpaid Solana Pay order.
// Use the wallet app's trusted RPC. No connection request or signing method.
import { fetchEncodedAccounts, getAddressDecoder } from '@solana/kit';
import {
  AccountState, TOKEN_PROGRAM_ADDRESS, decodeToken, findAssociatedTokenPda, getTokenSize
} from '@solana-program/token';
import { parseFundingOrder } from './funding.mjs';

const genesis = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const system = '11111111111111111111111111111111';
const lamports = n => typeof n === 'bigint' && n > 0n && n < (1n << 64n);

export function solanaWalletReader({ order, wallet, selected, rpc, paymentReserve, source, isCurrent }) {
  const terms = parseFundingOrder(order, 'usdc');
  const { kind, amount, swapReserve, accountRent, readBridgeInput, expiresAt } = source ?? {};
  if (terms?.to.native !== 'SOL' || !Number.isSafeInteger(expiresAt) || !lamports(paymentReserve) ||
      !(kind === 'swap' ? lamports(amount) && lamports(swapReserve)
        : kind === 'bridge' && typeof readBridgeInput === 'function')) return;
  const { accountId, to } = terms;
  const { asset, network } = to;
  const payer = selected()?.address;
  const deadline = Math.min(order.expiresAt, expiresAt);

  return async function read(signal) {
    const validUntil = Math.min(deadline, Date.now() + 15000);
    function check() {
      if (isCurrent !== undefined && isCurrent() !== true) throw new Error('Refresh the invoice');
      const account = selected();
      if (signal?.aborted || Date.now() >= validUntil || !payer || account?.address !== payer ||
          !wallet.accounts.includes(account) || !account.chains.includes('solana:mainnet') ||
          account.publicKey.length !== 32 || getAddressDecoder().decode(account.publicKey) !== payer) {
        throw new Error('Refresh the active wallet and checkout');
      }
    }

    // A wallet can change the RPC network while a balance or source read is pending.
    async function checkNetwork() {
      check();
      const current = await rpc.getGenesisHash().send({ abortSignal: signal });
      check();
      if (current !== genesis) throw new Error('Expected Solana mainnet');
    }

    await checkNetwork();
    const [ata] = await findAssociatedTokenPda({ owner: payer, mint: asset, tokenProgram: TOKEN_PROGRAM_ADDRESS });
    check();
    const [owner, token] = await fetchEncodedAccounts(rpc, [payer, ata], {
      commitment: 'confirmed', abortSignal: signal
    });
    await checkNetwork();
    if (!owner?.exists || owner.address !== payer || owner.executable !== false ||
        owner.programAddress !== system || owner.data.length !== 0 || !lamports(owner.lamports) ||
        owner.lamports < paymentReserve || token?.address !== ata) {
      throw new Error('Check SOL and the USDC account');
    }

    let available, rent = 0n;
    if (token.exists === true) {
      if (token.executable !== false || token.programAddress !== TOKEN_PROGRAM_ADDRESS ||
          token.data.length !== getTokenSize()) throw new Error('Check the payer USDC account');
      const data = decodeToken(token).data;
      if (data.mint !== asset || data.owner !== payer || data.state !== AccountState.Initialized) {
        throw new Error('Check the payer USDC account');
      }
      available = data.amount;
    } else if (token.exists === false && kind === 'swap' && lamports(accountRent)) {
      // The confirmed read found no associated account. Include rent in the
      // swap reserve before showing a market for a first USDC balance.
      available = 0n;
      rent = accountRent;
    } else {
      throw new Error('Check the payer USDC account');
    }
    const usdc = { accountId, network, asset, units: available.toString() };
    if (available >= terms.amount) return { validUntil, usdc };

    if (kind === 'bridge') {
      check();
      const input = await readBridgeInput(signal);
      await checkNetwork();
      if (!input?.network?.startsWith('eip155:') || !Number.isSafeInteger(input.expiresAt) ||
          input.expiresAt <= Date.now()) throw new Error('Refresh the bridge input');
      return { validUntil, usdc, source: input };
    }
    return {
      validUntil, usdc,
      source: {
        network, asset: system, amount: amount.toString(),
        gas: { accountId, network, asset: system, units: owner.lamports.toString(),
          requiredUnits: (swapReserve + paymentReserve + rent).toString() }
      }
    };
  };
}
