// Bitpont Fill Check • decimal token quantities are strings throughout.
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const isHex = (s,n) => typeof s === 'string' && s.length === n+2 && /^0x[0-9a-f]+$/i.test(s);
const addr = s => isHex(s,40) && BigInt(s) !== 0n;
const word = s => isHex(s,64);
const qty = s => typeof s === 'string' && /^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(s);
const same = (s,t) => s.toLowerCase() === t.toLowerCase();
const object = s => s !== null && typeof s === 'object' && !Array.isArray(s);
const scalar = n => 10n ** BigInt(n);
const fail = (state, reason) => ({
  state, reason, observed:null, delta:null, bps:null, vsMinimum:'unknown',
  matchesReport:null, logIndex:null, observedUnits:null
});
const invalid = msg => fail('invalid',msg);
const unknown = msg => fail('unknown',msg);

function decimal(text) {
  if (typeof text !== 'string' || text.length>116 ||
      !/^(?:0|[1-9][0-9]{0,77})(?:\.[0-9]{1,36})?$/.test(text)) return null;
  const [whole,fraction=''] = text.split('.');
  return {value: BigInt(whole+fraction), scale: fraction.length};
}
function display(n, precision, signed=false) {
  const sign = n<0n ? '-' : (signed && n>0n ? '+' : '');
  const raw = (n<0n ? -n : n).toString().padStart(precision+1,'0');
  if (!precision) return sign+raw;
  const fraction = raw.slice(-precision).replace(/0+$/,'');
  return sign+raw.slice(0,-precision)+(fraction ? '.'+fraction : '');
}
function inspect(x) {
  if (!object(x)) return invalid('Expected one JSON object.');
  const {chainId,receiptChainId,token,txHash,recipient,decimals,receipt:r} = x;
  if (![chainId,receiptChainId].every(i=>Number.isSafeInteger(i) && i>0))
    return invalid('Supply both chain IDs as positive integers.');
  if (!word(txHash) || !BigInt(txHash) || !addr(token) || !addr(recipient))
    return invalid('Check the transaction hash, output token and recipient.');
  if (!Number.isInteger(decimals) || decimals<0 || decimals>36)
    return invalid('Token decimals must be between 0 and 36.');
  const q = decimal(x.quote), m = decimal(x.minimum), p = decimal(x.reported);
  if (!q?.value || (x.minimum!=null && !m) || (x.reported!=null && !p))
    return invalid('Use plain decimal strings and a positive quote.');
  if (chainId!==receiptChainId) return unknown('The receipt came from another chain.');
  if (r===null) return fail('pending','No receipt supplied yet. The outcome is unresolved.');
  if (!object(r) || !word(r.transactionHash)) return invalid('A receipt with a transaction hash is required.');
  if (!same(r.transactionHash,txHash)) return unknown('Transaction hash mismatch.');
  if (r.chainId!=null && !((qty(r.chainId) && BigInt(r.chainId)===BigInt(chainId)) || r.chainId===chainId))
    return unknown('Receipt chain metadata conflicts with the expected chain.');
  if (r.status==='0x0' || r.status===0) return fail('reverted','The transaction reverted.');
  if (r.status!=='0x1' && r.status!==1) return unknown('Missing or unrecognized receipt status.');
  if (r.blockHash!=null && !word(r.blockHash) || r.blockNumber!=null && !qty(r.blockNumber))
    return invalid('Malformed block metadata.');
  if (!Array.isArray(r.logs) || r.logs.length>10000) return invalid('Expected a bounded receipt log array.');
  const observedLogs=[], seen=new Set();
  for (const log of r.logs) {
    if (!object(log) || !addr(log.address) || !Array.isArray(log.topics) ||
        log.topics.length>4 || !log.topics.every(word) || !qty(log.logIndex))
      return invalid('A log is malformed or has no canonical index.');
    if (log.removed!==undefined && log.removed!==false) return unknown('A log was removed or cannot be trusted.');
    if (!word(log.transactionHash) || !same(log.transactionHash,txHash)) return unknown('A log belongs to another or unspecified transaction.');
    for (const key of ['blockHash','blockNumber']) {
      if (log[key]!=null && (key==='blockHash' ? !word(log[key]) : !qty(log[key])))
        return invalid('Malformed log block metadata.');
      if (r[key]!=null && (log[key]==null || !same(r[key],log[key]))) return unknown('Log block metadata does not match the receipt.');
    }
    const idx=BigInt(log.logIndex).toString();
    if (seen.has(idx)) return unknown('Repeated log index. Check the original receipt.');
    seen.add(idx);
    if (!same(log.address,token) || !log.topics.length || !same(log.topics[0],TRANSFER)) continue;
    if (log.topics.length!==3 || !word(log.data) ||
        !log.topics.slice(1).every(t=>/^0x0{24}/i.test(t))) return unknown('Unexpected token event layout.');
    const [from,to] = log.topics.slice(1).map(t=>'0x'+t.slice(-40));
    if (same(from,recipient)) return unknown('The recipient also sent the output token. Manual attribution required.');
    if (same(to,recipient)) observedLogs.push({idx,amount:BigInt(log.data)});
  }
  if (!observedLogs.length) return unknown('No matching credit to this recipient. The quote cannot substitute for a transfer.');
  if (observedLogs.length!==1) return unknown('Multiple credits to this recipient. A single fill cannot be isolated.');
  const {idx,amount} = observedLogs[0];
  if (!amount) return unknown('A zero-value event cannot establish payment.');
  // Compare to the quoted minimum exactly, even when it has sub-unit precision.
  const scale = Math.max(decimals,q.scale);
  const expected=q.value*scalar(scale-q.scale);
  const diff=amount*scalar(scale-decimals)-expected;
  const versus = d=>amount*scalar(d.scale)-d.value*scalar(decimals);
  const units=((diff<0n ? -diff : diff)*100000000n+expected/2n)/expected;
  return {state:'observed',reason:'One matching ERC-20 credit in the supplied logs.',
    observed:display(amount,decimals), observedUnits:amount.toString(), logIndex:idx,
    delta:display(diff,scale,true), bps:display(diff<0n ? -units : units,4,true),
    vsMinimum:!m?'unknown':versus(m)<0n?'below':versus(m)>0n?'above':'equal',
    matchesReport:p ? versus(p)===0n : null};
}
export function check(input) {
  try {
    const result = inspect(input);
    if (result.state!=='invalid') {
      const {chainId,receiptChainId,txHash,token,recipient,decimals,quote,minimum,reported} = input;
      result.context = {chainId,receiptChainId,txHash,token,recipient,decimals,quote,
        minimum:minimum??null, reported:reported??null};
    }
    return result;
  }
  catch {return invalid('The supplied object could not be decoded.');}
}
