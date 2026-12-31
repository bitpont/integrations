import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

test('GMX notebook uses a shared UTC window and supports offline replay', () => {
  const script = fileURLToPath(new URL('./test_gmx_window.py', import.meta.url))
  execFileSync('python3', ['-I', '-B', script], { stdio: 'pipe' })
})
