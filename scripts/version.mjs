// Set a new version everywhere at once:  npm run version:set -- 1.2.0
// - package.json and package-lock.json (the extension takes its version from here)
// - android/app/build.gradle.kts: versionName, and versionCode one higher
// - CHANGELOG.md: an empty "## v1.2.0" section to fill in
import fs from 'node:fs'

const next = process.argv[2]
if (!/^\d+\.\d+\.\d+$/.test(next ?? '')) {
  console.error('Usage: npm run version:set -- 1.2.0')
  process.exit(1)
}

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const prev = pkg.version
pkg.version = next
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n')

if (fs.existsSync('package-lock.json')) {
  const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'))
  lock.version = next
  if (lock.packages?.['']) lock.packages[''].version = next
  fs.writeFileSync('package-lock.json', JSON.stringify(lock, null, 2) + '\n')
}

const gradle = 'android/app/build.gradle.kts'
let g = fs.readFileSync(gradle, 'utf8')
let code = 0
g = g.replace(/versionCode = (\d+)/, (_, n) => `versionCode = ${(code = Number(n) + 1)}`)
g = g.replace(/versionName = "[^"]*"/, `versionName = "${next}"`)
fs.writeFileSync(gradle, g)

const log = 'CHANGELOG.md'
let c = fs.readFileSync(log, 'utf8')
if (!c.includes(`## v${next}\n`)) {
  c = c.replace(/^(# [^\n]*\n\n)/, `$1## v${next}\n\n- \n\n`)
  fs.writeFileSync(log, c)
}

console.log(`${prev} -> ${next}  (Android versionCode ${code})`)
console.log('Next: write the changes into CHANGELOG.md. If android/ changed, rebuild the APK (docs/RELEASING.md).')
