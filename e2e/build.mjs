// Builds what the browser tests use: the website and the extension, both talking inside one browser.
import { execFileSync } from 'node:child_process'

process.env.VITE_TRANSPORT = 'local'
execFileSync('npx', ['vite', 'build', '--outDir', 'dist-e2e/web', '--logLevel', 'warn'], { stdio: 'inherit' })
execFileSync('node', ['scripts/build-extension.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, CUEUP_WEB_URL: 'http://localhost:4971', CUEUP_EXT_OUT: 'dist-e2e/extension' },
})
