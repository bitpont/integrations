import { sources, readPage } from './sources.mjs'
import { setTimeout as wait } from 'node:timers/promises'

const args = process.argv.slice(2)
const keys = args.length ? [...new Set(args)] : ['hyperliquid', 'phoenix']
if (keys.some(key => !Object.hasOwn(sources, key))) {
  console.error('Choose one or more sources:', Object.keys(sources).join(' '))
  process.exit(2)
}
for (const [i, key] of keys.entries()) {
  if (i) await wait(2250)
  const src = sources[key]
  try {
    const res = await fetch(src.url, {
      signal: AbortSignal.timeout(26000), redirect: 'error',
      headers: { Accept: src.resource ? 'application/json' : 'text/markdown',
        'User-Agent': 'Bitpont-public-integrations/1.0' }
    })
    if (!res.ok) {
      const after = res.headers.get('Retry-After')
      throw new Error('HTTP ' + res.status + (after ? ', Retry-After ' + after : ''))
    }
    const result = readPage(src, await res.text())
    process.stdout.write(JSON.stringify({ key, ...result }) + '\n')
  } catch (error) {
    // Exit nonzero so a failed read cannot silently become an empty data set.
    console.error(key + ': ' + error.message)
    process.exitCode = 1
    break
  }
}
