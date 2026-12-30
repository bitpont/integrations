// Plan a Base USDC payout batch. No wallet prompts, sends or transaction proposals.
import { markets, fundingOptions } from './funding.mjs';

const base = markets.find(m => m.network === 'eip155:8453');
const limit = 1n << 256n;
// Exact, reviewed source choices for Base payout shortfalls, not live quotes.
const sourceChoices = new Set([
  'base-eth', 'ethereum-usdc', 'solana-usdc', 'arbitrum-usdc', 'optimism-usdc', 'avalanche-usdc', 'polygon-usdc'
]);
const address = v => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v) &&
  !/^0x0{40}$/.test(v) ? v.toLowerCase() : undefined;
const record = v => v && typeof v === 'object' && !Array.isArray(v);
const units = v => typeof v === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(v) &&
  BigInt(v) < limit ? BigInt(v) : undefined;

function transfer(tx, safe) {
  if (!record(tx) || address(tx.to) !== base.asset || tx.value !== '0' ||
      Object.keys(tx).some(k => !['to', 'value', 'data', 'contractMethod', 'contractInputsValues'].includes(k))) return;
  const { data, contractMethod: method, contractInputsValues: values } = tx;
  let recipient, amount;
  if (data != null) {
    if (typeof data !== 'string' ||
        !/^0xa9059cbb0{24}[0-9a-f]{104}$/i.test(data)) return;
    recipient = address('0x' + data.slice(34, 74));
    amount = BigInt('0x' + data.slice(74));
  }
  if (method != null || values != null) {
    if (!record(method) || method.name !== 'transfer' || method.payable !== false ||
        !Array.isArray(method.inputs) || method.inputs.length !== 2 ||
        !record(values) || Object.keys(values).length !== 2) return;
    const [to, value] = method.inputs;
    if (to?.type !== 'address' || value?.type !== 'uint256' || to.name === value.name ||
        ![to, value].every(input => typeof input.name === 'string' &&
          /^[A-Za-z_][A-Za-z0-9_]*$/.test(input.name) && Object.hasOwn(values, input.name))) return;
    // Safe's Custom data view can retain the original form fields.
    // Count one transfer only when both representations agree exactly.
    const decodedRecipient = address(values[to.name]);
    const decodedAmount = units(values[value.name]);
    if (data != null && (recipient !== decodedRecipient || amount !== decodedAmount)) return;
    recipient = decodedRecipient;
    amount = decodedAmount;
  }
  if (recipient && recipient !== safe && recipient !== base.asset && amount) return { recipient, amount };
}

function totals(batch, owner) {
  const safe = address(owner);
  if (!safe || safe === base.asset || batch?.version !== '1.0' || batch.chainId !== '8453' ||
      !Number.isSafeInteger(batch.createdAt) || batch.createdAt <= 0 ||
      address(batch.meta?.createdFromSafeAddress) !== safe || !Array.isArray(batch.transactions) ||
      !batch.transactions.length || batch.transactions.length > 500) return;
  const payouts = [];
  let total = 0n;
  for (const tx of batch.transactions) {
    const payout = transfer(tx, safe);
    if (!payout || total + payout.amount >= limit) return;
    payouts.push(payout);
    total += payout.amount;
  }
  return { count: payouts.length, total, payouts };
}

function compare(summary, available, source) {
  if (!summary || available === undefined) return { state: 'unsupported' };
  const { count, total } = summary;
  const missing = total > available ? total - available : 0n;
  const result = { state: missing ? 'shortfall' : 'covered', count,
    totalUnits: String(total), missingUnits: String(missing) };
  if (missing && sourceChoices.has(source)) {
    const choice = fundingOptions(base).find(o =>
      (o.from.name + '-' + o.inputSymbol).toLowerCase() === source);
    if (choice) return { ...result, url: choice.url, label: choice.label };
  }
  return result;
}

// For offline planning with an independently checked address and spendable balance.
export function reviewPayouts(batch, { safeAddress, balanceUnits, source } = {}) {
  return compare(totals(batch, safeAddress), units(balanceUnits), source);
}

// For a trusted Safe Apps SDK instance in an existing Safe App. Supply any
// additional USDC earmarked outside this batch, including pending obligations.
export async function readSafePayouts(sdk, batch, options = {}) {
  const { safeAddress, reservedUnits, source, signal } = options;
  const owner = address(safeAddress);
  const summary = totals(batch, owner);
  const reserve = units(reservedUnits);
  if (!summary || reserve === undefined) return { state: 'unsupported' };
  let lastCheck = Date.now();
  let validUntil = lastCheck + 15000;
  let timer;
  const unavailable = { state: 'unavailable' };
  function stop() {
    const now = Date.now();
    if (signal?.aborted || now < lastCheck || now >= validUntil) throw Error('Refresh Safe review');
    lastCheck = now;
  }
  async function checkSafe() {
    stop();
    const info = await sdk.safe.getInfo();
    stop();
    if (info?.chainId !== 8453 || address(info.safeAddress) !== owner) throw Error('Safe changed');
    const chain = await sdk.safe.getChainInfo();
    stop();
    if (chain?.chainId !== '8453') throw Error('Network changed');
  }
  async function read() {
    await checkSafe();
    const block = await sdk.eth.getBlockByNumber(['latest', false]);
    stop();
    // Safe's RPC host passes hex quantities. The SDK also types numeric block fields.
    function quantity(v) {
      if (typeof v === 'string' && /^0x[1-9a-f][0-9a-f]{0,12}$/i.test(v)) v = Number(v);
      return Number.isSafeInteger(v) && v > 0 ? v : undefined;
    }
    const height = quantity(block?.number);
    const time = quantity(block?.timestamp) * 1000;
    if (!height) return unavailable;
    if (!Number.isSafeInteger(time) || time > lastCheck + 5000) return unavailable;
    validUntil = Math.min(validUntil, time + 30000);
    stop();
    const data = '0x70a08231' + owner.slice(2).padStart(64, '0');
    const balance = await sdk.eth.call([{ to: base.asset, data }, '0x' + height.toString(16)]);
    if (typeof balance !== 'string' || !/^0x[0-9a-f]{64}$/i.test(balance)) return unavailable;
    await checkSafe();
    stop();
    const available = BigInt(balance) - reserve;
    if (available < 0n) return unavailable;
    return { ...compare(summary, available, source), validUntil };
  }
  let cancel;
  const timeout = new Promise(resolve => {
    cancel = () => resolve(unavailable);
    timer = setTimeout(cancel, 15000);
    signal?.addEventListener('abort', cancel, { once: true });
  });
  try {
    const result = await Promise.race([read(), timeout]);
    if (result === unavailable || options.signal !== signal || options.source !== source ||
        address(options.safeAddress) !== owner || options.reservedUnits !== reservedUnits) return unavailable;
    // Equal totals can hide a changed beneficiary or a redistribution between payouts.
    const current = totals(batch, owner);
    if (current?.count !== summary.count || current.payouts.some(({ recipient, amount }, i) =>
      recipient !== summary.payouts[i].recipient || amount !== summary.payouts[i].amount)) return unavailable;
    stop();
    return result;
  } catch {
    return unavailable;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
