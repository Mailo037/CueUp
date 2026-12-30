// What is inside a signed Android app: its version, and the fingerprint of the key it was signed with.
// - the website asks for the version of public/cueup.apk, to tell people with an older app about it
// - the release compares both, so nobody gets the wrong app
//     node scripts/apk.mjs public/cueup.apk             shows them, fails if the key is wrong
//     node scripts/apk.mjs public/cueup.apk 1.5.0       fails if the version is another one, too
//     node scripts/apk.mjs public/cueup.apk --version   prints only the version
import { unzipSync } from 'fflate'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')

/** The manifest is stored in Android's own binary XML: a list of texts, then the elements. */
function manifest(bytes) {
  const b = Buffer.from(bytes)
  const u16 = (o) => b.readUInt16LE(o)
  const u32 = (o) => b.readUInt32LE(o)
  let texts = []
  for (let o = 8; o + 8 <= b.length; o += u32(o + 4)) {
    const type = u16(o)
    if (type === 0x0001) {
      const count = u32(o + 8)
      const utf8 = (u32(o + 16) & 0x100) !== 0
      const start = o + u32(o + 20)
      texts = Array.from({ length: count }, (_, i) => {
        let p = start + u32(o + 28 + i * 4)
        if (utf8) {
          p += b[p] & 0x80 ? 2 : 1 // length in characters
          const long = b[p] & 0x80
          const n = long ? ((b[p] & 0x7f) << 8) | b[p + 1] : b[p]
          p += long ? 2 : 1
          return b.toString('utf8', p, p + n)
        }
        const n = u16(p)
        return b.toString('utf16le', p + 2, p + 2 + n * 2)
      })
    } else if (type === 0x0102 && texts[u32(o + 20)] === 'manifest') {
      const first = o + 16 + u16(o + 24)
      const attrs = {}
      for (let i = 0; i < u16(o + 28); i++) {
        const a = first + i * u16(o + 26)
        const text = u32(a + 8)
        attrs[texts[u32(a + 4)]] = text !== 0xffffffff ? texts[text] : u32(a + 16)
      }
      return attrs
    }
  }
  throw new Error('no manifest in there')
}

/** SHA-256 of the certificate, from the signature block that sits right before the ZIP's table of contents. */
function fingerprint(b) {
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const table = b.readUInt32LE(end + 16)
  if (b.toString('latin1', table - 16, table) !== 'APK Sig Block 42') return null
  const size = Number(b.readBigUInt64LE(table - 24))
  // Every list and every entry in it starts with its length.
  const inner = (o) => o + 4
  for (let o = table - size; o < table - 24;) {
    const len = Number(b.readBigUInt64LE(o))
    const id = b.readUInt32LE(o + 8)
    if (id === 0x7109871a || id === 0xf05368c0) {
      const signed = inner(inner(inner(o + 12))) // signers > signer > signed data
      const certs = signed + 4 + b.readUInt32LE(signed) // after the digests
      const cert = inner(certs)
      const n = b.readUInt32LE(cert)
      const hash = createHash('sha256')
        .update(b.subarray(cert + 4, cert + 4 + n))
        .digest('hex')
      return hash.toUpperCase().match(/../g).join(':')
    }
    o += 8 + len
  }
  return null
}

export function readApk(file) {
  const b = readFileSync(file)
  const m = manifest(unzipSync(b, { filter: (f) => f.name === 'AndroidManifest.xml' })['AndroidManifest.xml'])
  return { version: m.versionName, code: m.versionCode, id: m.package, key: fingerprint(b) }
}

/** The key that phones expect: the same one that lets party links open the app. */
export const expectedKey = () =>
  JSON.parse(readFileSync(join(root, 'public/.well-known/assetlinks.json'), 'utf8'))[0].target.sha256_cert_fingerprints[0]

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, want] = process.argv.slice(2)
  const apk = readApk(file)
  if (want === '--version') {
    console.log(apk.version)
  } else {
    console.log(`${apk.id} ${apk.version} (${apk.code})\n${apk.key}`)
    const wrong = []
    if (apk.key !== expectedKey())
      wrong.push(`Signed with another key than the one in assetlinks.json (${expectedKey()}). Phones refuse it as an update.`)
    if (want && apk.version !== want) wrong.push(`The app says ${apk.version}, but this should be ${want}.`)
    for (const w of wrong) console.error(process.env.GITHUB_ACTIONS ? `::error::${w}` : w)
    if (wrong.length) process.exit(1)
  }
}
