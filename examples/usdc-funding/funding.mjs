// Public market links only. The caller chooses the network and supplies its own
// fresh balance. No wallet access, HTTP requests, signing or automatic retries.
// USDC issuances: https://developers.circle.com/stablecoins/usdc-contract-addresses
export const markets = Object.freeze([
  ['Base', 'eip155:8453', 'ETH', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'],
  ['Solana', 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', 'SOL', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
  ['Ethereum', 'eip155:1', 'ETH', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'],
  ['Arbitrum', 'eip155:42161', 'ETH', '0xaf88d065e77c8cc2239327c5edb3a432268e5831'],
  ['Avalanche', 'eip155:43114', 'AVAX', '0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e'],
  ['Polygon', 'eip155:137', 'POL', '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'],
  ['Optimism', 'eip155:10', 'ETH', '0x0b2c639c533813f4aa9d7837caf62653d097ff85']
].map(([name, network, native, asset]) => Object.freeze({name, network, native, asset})));

function matchesToken(token, market) {
  return typeof token?.asset === 'string' && token.network === market.network &&
    (market.native === 'SOL' ? token.asset === market.asset
      : /^0x[0-9a-fA-F]{40}$/.test(token.asset) && token.asset.toLowerCase() === market.asset);
}

function identify(token) {
  return markets.find(m => matchesToken(token, m));
}

// Source only. Binance-Peg USDC is not a native USDC payment asset.
export const binancePeg = Object.freeze({
  network: 'eip155:56', native: 'BNB', asset: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'
});

// Use only reviewed constants in URLs, never a path, redirect or payee from a request.
export function fundingOptions(token, settings) {
  const to = identify(token);
  if (!to) return [];
  const target = to.name.toLowerCase();
  const sources = markets.filter(m => m !== to);
  function option(from, inputSymbol) {
    const swap = from === to;
    const path = swap
      ? '/swap/' + (target === 'solana' ? '' : target + '/') + to.native.toLowerCase() + '/usdc/#swap-workspace'
      : '/bridge/' + from.name.toLowerCase() + '/' + inputSymbol.toLowerCase() + '/' + target + '/usdc/#bridgeTicket';
    const label = swap ? 'Swap ' + to.native + ' to USDC on ' + to.name
      : inputSymbol === 'USDC' ? 'Bridge USDC from ' + from.name + ' to ' + to.name
      : 'Bridge ' + inputSymbol + ' from ' + from.name + ' to USDC on ' + to.name;
    return {kind: swap ? 'swap' : 'bridge', from, to, inputSymbol, label, url: 'https://www.bitpont.com' + path};
  }
  // Existing clients can keep treating every bridge input as USDC.
  const options = [option(to, to.native), ...sources.map(from => option(from, 'USDC'))];
  if (settings?.nativeBridges === true) {
    options.push(...sources.map(from => option(from, from.native)));
  }
  return options;
}

// Balance and request are decimal strings in atomic units (1 USDC = 1,000,000).
function units(value, market) {
  if (typeof value !== 'string' || value.length > 78 || !/^(0|[1-9][0-9]*)$/.test(value)) return;
  const n = BigInt(value);
  if (n < (1n << (market.native === 'SOL' ? 64n : 256n))) return n;
}

// The CAIP-2 network and USDC contract or mint are authoritative. Optional
// wallet metadata can rule out a match but cannot substitute for either field.
function x402Market(token) {
  if (!token) return;
  const { network, asset, chainId, decimals } = token;
  if (decimals !== undefined && decimals !== 6) return;
  if (chainId !== undefined && (!Number.isSafeInteger(chainId) || network !== 'eip155:' + chainId)) return;
  return identify({ network, asset });
}

// Pass the original v2 client context. This projects the selected funding need
// only. The payment client remains responsible for validating the whole request.
export function reviewX402(context, balance, settings) {
  const {paymentRequired, selectedRequirements: selected} = context ?? {};
  let market;
  try { market = x402Market(selected); } catch { return {state: 'unsupported', options: []}; }
  const amount = market && units(selected.amount, market);
  if (paymentRequired?.x402Version !== 2 || !Array.isArray(paymentRequired.accepts) ||
      !paymentRequired.accepts.includes(selected) || selected?.scheme !== 'exact' || !amount ||
      typeof selected.payTo !== 'string' || !selected.payTo.trim() ||
      !Number.isSafeInteger(selected.maxTimeoutSeconds) || selected.maxTimeoutSeconds <= 0) {
    return {state: 'unsupported', options: []};
  }
  const unknown = {state: 'balance-unknown', market, options: []};
  let available, expiresAt;
  try {
    if (x402Market(balance) !== market) return unknown;
    available = units(balance.units, market);
    expiresAt = balance.expiresAt;
  } catch { return unknown; }
  const fresh = () => expiresAt === undefined || (Number.isSafeInteger(expiresAt) && expiresAt > Date.now());
  if (available === undefined || !fresh()) return unknown;
  const result = available >= amount ? {state: 'covered', market, options: []} : {
    state: 'shortfall', market, missingUnits: String(amount - available),
    options: fundingOptions(market, settings)
  };
  // Preserve the host's deadline for both states. A review never renews it.
  if (expiresAt === undefined) return result;
  return fresh() ? {...result, expiresAt} : unknown;
}

// Bitpont bridge identifiers for native balances. A wrapped token cannot pay gas.
function gasAsset(market) {
  const solana = market.native === 'SOL';
  return {
    network: market.network, name: market.name, symbol: market.native,
    asset: solana ? '1'.repeat(32) : '0x' + '0'.repeat(40),
    decimals: solana ? 9 : 18
  };
}

// A wallet may provide an EVM chain ID alongside the required network.
// Check each read against its own market, including gas reserved on the source.
function matchesNetworkAndDecimals(row, market, decimals) {
  if (row?.network !== market.network) return false;
  const { chainId, decimals: precision } = row;
  return (precision === undefined || precision === decimals) &&
    (chainId === undefined || (Number.isSafeInteger(chainId) && market.network === 'eip155:' + chainId));
}

// The host supplies an independent gas estimate and spendable native balance,
// both bound to the same local account and expiring in Unix milliseconds.
export function reviewGas(reserve, balance) {
  const now = Date.now();
  const fresh = value => Number.isSafeInteger(value) && value > now;
  const market = markets.find(m => m.network === reserve?.network);
  const to = market && gasAsset(market);
  const needed = market && units(reserve.units, market);
  if (!needed || !fresh(reserve.expiresAt) || typeof reserve.accountId !== 'string' ||
      !reserve.accountId.trim() || reserve.asset !== to.asset ||
      !matchesNetworkAndDecimals(reserve, market, to.decimals)) {
    return {state: 'unsupported', options: []};
  }
  const available = matchesNetworkAndDecimals(balance, market, to.decimals) && balance.asset === to.asset &&
    balance.accountId === reserve.accountId && fresh(balance.expiresAt)
    ? units(balance.units, market) : undefined;
  if (available === undefined) return {state: 'balance-unknown', options: []};
  if (available >= needed) return {state: 'covered', options: []};

  // A local swap could itself need the gas the payer is missing.
  const options = markets.filter(m => m !== market).map(m => {
    const from = gasAsset(m);
    const path = [from.name, from.symbol, to.name, to.symbol].join('/').toLowerCase();
    return {
      kind: 'bridge', from, to, inputSymbol: from.symbol,
      label: 'Bridge ' + from.symbol + ' from ' + from.name + ' to ' + to.symbol + ' on ' + to.name,
      url: 'https://www.bitpont.com/bridge/' + path + '/#bridgeTicket'
    };
  });
  return {state: 'shortfall', missingUnits: String(needed - available),
    expiresAt: Math.min(reserve.expiresAt, balance.expiresAt), options};
}

// The panel checks the request before asking the wallet for balances. Reuse
// the same parsing rules when a snapshot arrives or a host calls us directly.
export function parseFundingOrder(order, mode) {
  const to = identify(order);
  if (!to || (mode !== 'usdc' && mode !== 'gas')) return;
  // Both modes check a USDC payment. Gas is priced separately in native units.
  if (!matchesNetworkAndDecimals(order, to, 6)) return;
  if (mode === 'gas' && to.native !== 'ETH') return;
  const amount = units(order.amount, to);
  const { accountId, expiresAt } = order;
  if (!amount || typeof accountId !== 'string' || !accountId.trim() || !Number.isSafeInteger(expiresAt)) return;
  return { to, amount, accountId };
}

// Opt in when the host can verify one particular source as well as the
// destination. Use the same local account ID and the earliest read deadline.
export function reviewGasSource(order, snapshot) {
  const terms = parseFundingOrder(order, 'gas');
  if (!terms) return { state: 'unsupported' };
  const { to, amount, accountId } = terms;
  if (!Number.isSafeInteger(snapshot?.validUntil)) return { state: 'expired' };
  let expiresAt = Math.min(order.expiresAt, snapshot.validUntil);
  // A combined snapshot cannot extend the lifetime of an individual read.
  for (const row of [snapshot.gas, snapshot.usdc, snapshot.source, snapshot.source?.gas, snapshot.source?.usdc]) {
    if (row?.expiresAt === undefined) continue;
    if (!Number.isSafeInteger(row.expiresAt)) return { state: 'expired' };
    expiresAt = Math.min(expiresAt, row.expiresAt);
  }
  if (expiresAt <= Date.now()) return { state: 'expired' };

  function usdc(row, market) {
    if (!matchesNetworkAndDecimals(row, market, 6)) return;
    if (identify(row) === market && row.accountId === accountId) return units(row.units, market);
  }
  const available = usdc(snapshot.usdc, to);
  if (available === undefined) return { state: 'unknown' };
  if (available < amount) return { state: 'payment-shortfall', validUntil: expiresAt };

  const gas = snapshot.gas;
  if (!matchesNetworkAndDecimals(gas, to, 18)) return { state: 'unknown' };
  const reserve = { network: to.network, accountId, asset: gasAsset(to).asset, units: gas?.requiredWei, expiresAt };
  const result = reviewGas(reserve, { ...gas, expiresAt });
  if (result.state === 'covered') return { state: 'covered', validUntil: expiresAt };
  if (result.state !== 'shortfall') return { state: 'unknown' };

  const source = snapshot.source;
  const option = result.options.find(o => o.from.network === source?.network && o.inputSymbol === 'ETH');
  const blocked = { state: 'check-source', validUntil: expiresAt };
  if (!option) return blocked;
  const from = markets.find(m => m.network === option.from.network);
  if (!coversFundingInput(from, source, accountId, source.gas?.requiredWei)) return blocked;

  const shortfall = { state: 'shortfall', missingWei: result.missingUnits, validUntil: expiresAt };
  // The source token and receiving field fit together on the two reviewed
  // Arbitrum to Base gas forms. Other markets keep their original entry.
  const focus = source.focusSourceToken === true &&
    from.network === 'eip155:42161' && to.network === 'eip155:8453';
  const native = source.asset === option.from.asset;
  const label = native ? option.label : 'Bridge USDC from ' + from.name + ' to ETH on ' + to.name;
  const url = native ? option.url :
    'https://www.bitpont.com/bridge/' + from.name.toLowerCase() + '/usdc/' + to.name.toLowerCase() + '/eth/#bridgeTicket';
  return { ...shortfall, label, url: focus ? url.replace(/#bridgeTicket$/, '#sourceToken') : url };
}

// A source check needs its asset balance and enough native gas for the chosen
// input. Both reads belong to this order's account and have a shared deadline.
function coversFundingInput(from, source, accountId, requiredGas) {
  const native = gasAsset(from);
  const input = units(source.amount, from);
  const gas = source.gas;
  const tokenDecimals = from === binancePeg ? 18 : 6;
  const inputDecimals = source.asset === native.asset ? native.decimals : tokenDecimals;
  if ((source.accountId !== undefined && source.accountId !== accountId) ||
      !matchesNetworkAndDecimals(source, from, inputDecimals) ||
      !matchesNetworkAndDecimals(gas, from, native.decimals)) return false;
  if (!input || gas.accountId !== accountId || gas.asset !== native.asset) return false;
  const fee = units(requiredGas, from);
  const available = units(gas.units, from);
  if (!fee || available === undefined || available < fee) return false;
  if (source.asset === native.asset) return available >= input + fee;
  const balance = source.usdc;
  if (!matchesNetworkAndDecimals(balance, from, tokenDecimals)) return false;
  if (!matchesToken(source, from) || !matchesToken(balance, from) || balance.accountId !== accountId) return false;
  const tokens = units(balance.units, from);
  return tokens !== undefined && tokens >= input;
}

// Offer one reviewed market after checking the exact USDC shortfall and a
// selected input. A market link cannot establish a quote, a credit or consent.
export function reviewUsdcSource(order, snapshot) {
  const terms = parseFundingOrder(order, 'usdc');
  if (!terms) return { state: 'unsupported' };
  const { to, amount, accountId } = terms;

  const { usdc, source } = snapshot ?? {};
  if (!Number.isSafeInteger(snapshot?.validUntil)) return { state: 'expired' };
  let validUntil = Math.min(order.expiresAt, snapshot.validUntil);
  for (const row of [usdc, source, source?.gas, source?.usdc]) {
    if (row?.expiresAt === undefined) continue;
    if (!Number.isSafeInteger(row.expiresAt)) return { state: 'expired' };
    validUntil = Math.min(validUntil, row.expiresAt);
  }
  if (validUntil <= Date.now()) return { state: 'expired' };

  // Compare only like units, including when a balance appears to cover the order.
  if (!matchesNetworkAndDecimals(usdc, to, 6)) return { state: 'unknown' };
  const available = identify(usdc) === to && usdc.accountId === accountId ? units(usdc.units, to) : undefined;
  if (available === undefined) return { state: 'unknown' };
  if (available >= amount) return { state: 'covered', validUntil };

  const blocked = { state: 'check-source', validUntil };
  if (source?.network === binancePeg.network) {
    const base = to.network === 'eip155:8453';
    if (!markets.includes(to)) return blocked;
    if (source.decimals !== 18 || source.usdc?.decimals !== 18 || !matchesToken(source, binancePeg) ||
        !coversFundingInput(binancePeg, source, accountId, source.gas?.requiredUnits)) return blocked;
    return {
      state: 'shortfall', validUntil, missingUnits: String(amount - available),
      label: 'Bridge Binance-Peg USDC from BNB Smart Chain to USDC on ' + to.name,
      url: base ? 'https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#sourceToken'
        : 'https://www.bitpont.com/bridge/evm-56/usdc/' + to.name.toLowerCase() + '/usdc/#bridgeTicket'
    };
  }
  const from = markets.find(m => m.network === source?.network);
  if (!from) return blocked;
  const inputSymbol = source.asset === gasAsset(from).asset ? from.native : 'USDC';
  const option = fundingOptions(to, { nativeBridges: true }).find(
    o => o.from === from && o.inputSymbol === inputSymbol
  );
  if (!option || !coversFundingInput(from, source, accountId, source.gas?.requiredUnits)) return blocked;
  // The selected wallet opts in only for reviewed USDC forms where this
  // anchor keeps the Base recipient in view. Leave all other callers alone.
  const focusToken = source.focusSourceToken === true &&
    to.network === 'eip155:8453' && inputSymbol === 'USDC' &&
    ['eip155:1', 'eip155:42161', 'eip155:10', 'eip155:43114', 'eip155:137'].includes(from.network);
  const url = focusToken ? option.url.replace(/#bridgeTicket$/, '#sourceToken') : option.url;
  return { state: 'shortfall', validUntil, missingUnits: String(amount - available), label: option.label, url };
}
