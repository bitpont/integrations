import { createConnectorRuntime } from '@oomol-lab/open-connector'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { bitpont } from './provider.mjs'

const input = {
  chainId: 'evm:42161',
  contract: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
  expectedDecimals: 6
}

const dataDir = await mkdtemp(join(tmpdir(), 'bitpont-example-'))
const publicOrigin = 'https://connector.example'
const action = 'bitpont.check_arbitrum_usdc'
const runtimeToken = randomUUID()
try {
  const runtime = await createConnectorRuntime({
    dataDir, publicOrigin, adminToken: randomUUID(), runtimeToken,
    actionPolicy: { allowedActions: [action], blockedProxies: ['*'], blockedTriggers: ['*'] },
    customProviders: [bitpont]
  })
  try {
    const response = await runtime.fetch(new Request(publicOrigin + '/v1/actions/' + action, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + runtimeToken },
      body: JSON.stringify({ input })
    }))
    const result = await response.json()
    console.log(JSON.stringify(result, null, 2))
    if (!response.ok || !result.success) process.exitCode = 1
  } finally {
    await runtime.close()
  }
} finally {
  await rm(dataDir, { recursive: true, force: true })
}
