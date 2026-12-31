import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepare, asUSDC, toUnits, token} from './batch.mjs';
import {readSafePayouts} from '../usdc-funding/safe-payouts.mjs';

const file = readFileSync(new URL('../usdc-funding/safe-demo/synthetic-batch.json', import.meta.url), 'utf8');
const owner = '0x' + '1'.repeat(40);
const recipient = '0x' + '2'.repeat(40);
const csv = 'address,amount\r\n' + recipient + ',12.000001\r\n0x' + '3'.repeat(40) + ',12.999999\r\n';

test('both Safe transfer representations round trip as exact CSV', () => {
  const x = prepare(file, owner, '2');
  assert.equal(x.total, '25');
  assert.equal(x.csv, csv);
  assert.deepEqual(x.rows, prepare(csv, owner, '2').rows);
  assert.equal(x.reservedUnits, '2000000');
  assert.equal(asUSDC(toUnits('9007199254740993.000001')), '9007199254740993.000001');
  assert.equal(asUSDC('0'), '0');
  assert.equal(asUSDC('10000000'), '10');
});

test('rejects invalid batches and mismatched Safe, asset, chain and amount', () => {
  for (const bad of [csv.replace('12.000001','1e2'), csv.replace('12.000001','0.0000001'),
    csv.replace('12.000001','0'), csv.replace(recipient, owner), csv.replace(recipient, token),
    csv.replace(recipient,'0x' + '3'.repeat(40)), csv.replace(recipient, '=1+2'),
    csv.replace(recipient, '0x' + '0'.repeat(40)), csv.replace('12.000001','11,500'),
    file.replace(owner, recipient), file.replace('8453','1'), file.replace('0x833589', '0x833588')]) {
    assert.throws(() => prepare(bad, owner, '0'));
  }
  assert.throws(() => prepare(csv,owner,'-1'));
  const rows = Array.from({length:51}, (_,i) => '0x' + (i+100).toString(16).padStart(40, '0') + ',0.000001');
  assert.throws(() => prepare('address,amount\n'+rows.join('\n'),owner,'0'));
  assert.equal(prepare('address,amount\n'+rows.slice(0,50).join('\n'),owner,'0').total,'0.00005');
});

test('only a verified shortfall returns a swap for the Base Safe', async () => {
  const data = prepare(csv,owner,'2');
  const sdk = {
    safe:{getInfo:async()=>({chainId:8453,safeAddress:owner}),getChainInfo:async()=>({chainId:'8453'})},
    eth:{getBlockByNumber:async()=>({number:55,timestamp:Math.floor(Date.now()/1000)}),
      call:async()=> '0x' + (26999999).toString(16).padStart(64,'0')}
  };
  const check = () => readSafePayouts(sdk,data.batch,{safeAddress:owner,reservedUnits:data.reservedUnits,source:'base-eth'});
  const short = await check();
  assert.equal(short.missingUnits,'1');
  assert.equal(short.url,'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace');
  sdk.eth.call = async () => '0x' + (27000000).toString(16).padStart(64,'0');
  assert.equal((await check()).state,'covered');
  assert.equal((await check()).url,undefined);
  sdk.safe.getChainInfo = async () => ({chainId:'1'});
  assert.equal((await check()).state,'unavailable');
});
