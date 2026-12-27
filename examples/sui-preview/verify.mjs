// Offline decoder assertions for this exact synthetic shape only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bcs } from '@mysten/sui/bcs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'));
const { sender, recipient, quote, cases } = fixture;
assert.equal(fixture.synthetic, true);
assert.equal(fixture.executable, false);
assert.equal(fixture.gasUsed, null);
assert.equal(fixture.totalDebitIncludingGas, null);
assert.equal(quote.network, 'sui:mainnet');
assert.equal(quote.amount, '1000000000');
assert.equal(quote.feeBps, 40);
assert.equal(quote.feeAmount, '4000000');
assert.equal(quote.netInput, '996000000');
assert.equal(quote.feeRecipient, '0x5ce1dab0abb58d703c7b03986f3b6b8cb07c6a8bbd557a657d87ebca12e9a419');
assert.equal(quote.slippageBps, 50);
assert.equal(BigInt(quote.output) * 9950n / 10000n, BigInt(quote.minimum));
assert.equal(cases.length, 3);

for (const [index, sample] of cases.entries()) {
  const bytes = Buffer.from(sample.bytes, 'base64');
  const data = bcs.TransactionData.parse(bytes);
  assert.equal(bcs.TransactionData.serialize(data).toBase64(), sample.bytes);
  const { kind, sender: owner, gasData, expiration } = data.V1;
  assert.equal(owner, sender);
  assert.equal(gasData.owner, owner);
  assert.equal(gasData.budget, fixture.gasBudget);
  assert.deepEqual(gasData.payment, []);
  assert.equal(expiration.Epoch, 0);

  const { inputs, commands } = kind.ProgrammableTransaction;
  assert.equal(inputs.length, 5);
  assert.equal(commands.length, 4);
  const [split, fee, swap, receive] = [
    commands[0].SplitCoins, commands[1].TransferObjects,
    commands[2].MoveCall, commands[3].TransferObjects
  ];
  const read = (arg, type, size) => {
    const raw = Buffer.from(inputs[arg.Input].Pure.bytes, 'base64');
    assert.equal(raw.length, size);
    return type.parse(raw);
  };
  assert.equal(split.coin.$kind, 'GasCoin');
  assert.equal(split.amounts.length, 2);
  const [cost, routed] = split.amounts.map(arg => read(arg, bcs.U64, 8));
  assert.equal(cost, quote.feeAmount);
  assert.equal(routed, quote.netInput);
  assert.equal(BigInt(cost) + BigInt(routed), BigInt(quote.amount));
  assert.deepEqual(fee.objects.map(o => o.NestedResult), [[0, 0]]);
  assert.equal(read(fee.address, bcs.Address, 32), quote.feeRecipient);
  assert.equal(swap.package, '0x' + '0'.repeat(64));
  assert.equal(swap.module, 'preview_fixture');
  assert.equal(swap.function, 'mock_swap');
  assert.deepEqual(swap.typeArguments, [quote.from, quote.to]);
  assert.equal(swap.arguments.length, 2);
  assert.deepEqual(swap.arguments[0].NestedResult, [0, 1]);
  assert.deepEqual(receive.objects.map(o => o.Result), [2]);
  const address = read(receive.address, bcs.Address, 32);
  const minimum = read(swap.arguments[1], bcs.U64, 8);
  assert.equal(address, sample.recipient);
  assert.equal(minimum, sample.minimum);
  const differences = [];
  if (address !== recipient) differences.push('recipient');
  if (minimum !== quote.minimum) differences.push('minimum');
  assert.deepEqual(differences, sample.expectedDifferences);
  assert.deepEqual(differences, [[], ['recipient'], ['minimum']][index]);
  if (index === 2) assert.equal(BigInt(minimum), BigInt(quote.minimum) - 1n);
  console.log(sample.name, differences.length ? 'mismatch in ' + differences.join(', ') : 'reference decoded');
}
