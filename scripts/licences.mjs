// CueUp ships code and fonts by other people. Their licences ask us to pass the notices on,
// so every build puts them into THIRD_PARTY_LICENSES.txt: on the website and in the extension.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const PACKAGE = /^(.*\/node_modules\/((?:@[^/]+\/)?[^/]+))\//

/** What a package says about itself. */
function notice(dir) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f))
  const by = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
  const text = file ? readFileSync(join(dir, file), 'utf8').trim() : by ? `Copyright (c) ${by}` : ''
  return `${pkg.name} ${pkg.version} (${pkg.license ?? 'see below'})\n${pkg.homepage ?? ''}\n\n${text}`.replace(/\n{3,}/g, '\n\n')
}

/** A Vite plugin. Looks at what really ended up in the bundle. */
export function licences() {
  return {
    name: 'cueup-licences',
    apply: 'build',
    generateBundle() {
      const dirs = new Set()
      for (const id of this.getModuleIds()) {
        const m = PACKAGE.exec(id.replace(/^\0/, ''))
        if (m && existsSync(join(m[1], 'package.json'))) dirs.add(m[1])
      }
      const line = '\n\n' + '-'.repeat(80) + '\n\n'
      const all = [...dirs].map(notice).sort((a, b) => a.localeCompare(b))
      const head = 'CueUp uses these libraries and fonts. Thank you to everyone who made them.'
      this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_LICENSES.txt', source: [head, ...all].join(line) + '\n' })
    },
  }
}
