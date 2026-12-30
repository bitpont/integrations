import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = 'examples/usdc-funding/';
const root = fileURLToPath(new URL('../', import.meta.url));
test('show recovery instructions until the developer checkout initializes', () => {
  const page = readFileSync(join(root, folder, 'stripe-checkout.html'), 'utf8');
  assert.match(page, /id="startup" role="status">[^]*Bitpont-Stripe-checkout-test\.html[^]*STRIPE\.md/);
  assert.match(page, /render\(\);\s+get\('startup'\)\.remove\(\);/);
});
