import {getAddress, isAddress} from 'viem';
import {basePayoutRows} from '../usdc-funding/safe-payouts.mjs';

export const token = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

export function selectedSafe(info) {
  const address = info?.safeAddress;
  if (info?.chainId !== 8453 || typeof address !== 'string' || !isAddress(address) ||
      /^0x0{40}$/.test(address) || address.toLowerCase() === token) return;
  return getAddress(address);
}

// Only forward Safe's documented source value. Discard arbitrary referral data.
export function bitpontUrl(base, search) {
  const url = new URL(base);
  if (url.origin !== 'https://www.bitpont.com' || url.username || url.password ||
      !['/swap/base/eth/usdc/', '/treasury/base/bulk-payments/'].includes(url.pathname)) {
    throw Error('Unsupported Bitpont destination.');
  }
  url.search = '';
  if (url.hash !== '#swap-workspace') url.hash = '';
  const source = new URLSearchParams(search).getAll('utm_source');
  if (source.length === 1 && source[0] === 'SafeWallet') url.searchParams.set('utm_source', 'SafeWallet');
  return url.href;
}

export function toUnits(text) {
  if (typeof text !== 'string' || !/^(?:0|[1-9]\d{0,17})(?:\.\d{1,6})?$/.test(text)) {
    throw Error('Use up to six decimal places and no commas or currency symbols.');
  }
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole + fraction.padEnd(6, '0')).toString();
}

export function asUSDC(units) {
  const digits = BigInt(units).toString().padStart(7, '0');
  return (digits.slice(0, -6) + '.' + digits.slice(-6)).replace(/\.?0+$/, '');
}

function fromCSV(text, owner) {
  const [header, ...lines] = text.replace(/\r?\n$/, '').split(/\r?\n/);
  if (header !== 'address,amount' || !lines.length || lines.length > 50) {
    throw Error('Use the CSV header address,amount and 1 to 50 recipient rows.');
  }
  const transactions = lines.map((line, i) => {
    const parts = line.split(',');
    if (parts.length !== 2 || !isAddress(parts[0])) throw Error('Check the address in CSV row ' + (i + 2) + '.');
    const amount = toUnits(parts[1]);
    return {to: token, value: '0',
      data: '0xa9059cbb' + parts[0].slice(2).padStart(64, '0') + BigInt(amount).toString(16).padStart(64, '0')};
  });
  return {version:'1.0', chainId:'8453', meta:{createdFromSafeAddress:owner}, createdAt:Date.now(), transactions};
}

export function prepare(text, owner, reserve) {
  if (!isAddress(owner) || /^0x0{40}$/.test(owner) || owner.toLowerCase() === token) {
    throw Error('Enter the Base Safe address from an independent record. Check mixed-case spelling.');
  }
  const reservedUnits = toUnits(reserve);
  text = text.replace(/^\uFEFF/, '');
  let batch;
  if (text.trimStart().startsWith('{')) {
    try { batch = JSON.parse(text); } catch { throw Error('Invalid Transaction Builder JSON.'); }
  } else {
    batch = fromCSV(text, owner);
  }
  const rows = basePayoutRows(batch, owner);
  if (!rows || rows.length > 50 || new Set(rows.map(r => r.recipient)).size !== rows.length) {
    throw Error('Check the Safe, Base network and native USDC. Use 1–50 positive transfers to distinct recipients, excluding the Safe and token contract.');
  }
  for (const row of rows) {
    row.recipient = getAddress(row.recipient);
    row.amount = asUSDC(row.units);
    if (toUnits(row.amount) !== row.units) throw Error('Check the USDC amount.');
  }
  const total = rows.reduce((sum, row) => sum + BigInt(row.units), 0n);
  const csv = ['address,amount', ...rows.map(r => r.recipient + ',' + r.amount)].join('\r\n') + '\r\n';
  return {batch, rows, csv, reservedUnits, total: asUSDC(total), owner: getAddress(owner)};
}
