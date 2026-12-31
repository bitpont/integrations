// Node 22+. One public reserve read and one loopback push per run.
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const reserve = 'https://www.bitpont.com/api/v1/read/aave.reserve?network=base';
const title = 'USDC supply APY · Aave Base';
const maxAge = 15 * 60 * 1000;
const unavailable = () => ({ title, value: 'Unavailable', level: 'warn', ttl: 900 });

export function widget(snapshot, now = Date.now()) {
  const d = snapshot?.data;
  if (snapshot?.resource !== 'aave.reserve' || snapshot.state !== 'available' ||
      snapshot.freshness !== 'observed' || d?.slug !== 'base' || d.chainId !== 8453 ||
      d.symbol !== 'USDC' || d.decimals !== 6 ||
      d.asset !== '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' ||
      d.pool !== '0xa238dd80c259a72e81d7e4664a9801593f98d1c5' ||
      d.active !== true || d.frozen !== false || d.paused !== false ||
      !Number.isFinite(d.apy) || d.apy < 0) return unavailable();

  const at = d.blockTimestampMs;
  const ttl = Math.floor((maxAge - Math.max(0, now - at)) / 1000);
  if (!Number.isSafeInteger(at) || at > now + 30000 || ttl < 1) return unavailable();

  // The endpoint already gives a percentage. Keep zero distinct from a tiny rate.
  const value = d.apy > 0 && d.apy < 0.01 ? '<0.01%' : d.apy.toFixed(2) + '%';
  return { title, value, sub: 'Block ' + new Date(at).toISOString().slice(11, 19) + ' UTC', ttl };
}

export async function publish(port, request = fetch) {
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('Use your local PhoneBox port, for example 8765.');
  }
  let panel = unavailable();
  try {
    const response = await request(reserve, { signal: AbortSignal.timeout(10000), redirect: 'error' });
    if (response.ok) panel = widget(await response.json());
  } catch {
    // Replace the last reading before it can look like a current rate.
  }
  const result = await request('http://127.0.0.1:' + port + '/api/push/aave-base-usdc', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(panel), signal: AbortSignal.timeout(5000), redirect: 'error',
  });
  if (!result.ok) throw new Error('PhoneBox rejected the push (HTTP ' + result.status + ').');
  return panel;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const watch = process.argv.includes('--watch');
  do {
    try {
      console.log(await publish(process.env.PHONEBOX_PORT ?? '8765'));
    } catch (error) {
      console.error('Check that PhoneBox is running on this PC.', error.message);
      if (!watch) process.exitCode = 1;
    }
    if (watch) await wait(600000);
  } while (watch);
}
