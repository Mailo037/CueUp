// Serves the built website the way Vercel does (rewrites from vercel.json), plus small test
// pages and videos under /_test/. A second port stands in for "some other website".
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const web = join(root, 'dist-e2e/web')
const rules = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).rewrites.map((r) => [new RegExp(`^${r.source}$`), r.destination])
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

function sendFile(req, res, file) {
  const { size } = statSync(file)
  const type = TYPES[extname(file)] ?? 'application/octet-stream'
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  const start = range ? Number(range[1]) : 0
  const end = range && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1
  res.writeHead(range ? 206 : 200, {
    'content-type': type,
    'content-length': end - start + 1,
    'accept-ranges': 'bytes',
    ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
  })
  createReadStream(file, { start, end }).pipe(res)
}

function handle(req, res) {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (path === '/_test/broken' || path === '/_test/fixed') {
    // A cookie, so only the browser that asked for it is in trouble.
    res.setHeader('set-cookie', `broken=1; path=/${path.endsWith('fixed') ? '; max-age=0' : ''}`)
    return res.end('ok')
  }
  const isFile = (f) => existsSync(f) && statSync(f).isFile()
  if (path.startsWith('/_test/')) {
    const name = path.slice(7)
    const file = [join(root, 'e2e/media', name), join(root, 'e2e/pages', name)].find(isFile)
    // `?slow=6000` answers late, like a video that takes its time.
    const wait = Number(/[?&]slow=(\d+)/.exec(req.url)?.[1] ?? 0)
    if (file) return void setTimeout(() => sendFile(req, res, file), wait)
    res.writeHead(404)
    return res.end()
  }
  const file = join(web, path)
  if (path !== '/' && isFile(file)) return sendFile(req, res, file)
  if (path === '/' || rules.some(([re]) => re.test(path))) {
    if (/\bbroken=1/.test(req.headers.cookie ?? '')) {
      res.writeHead(500, { 'content-type': 'text/html' })
      return res.end('<h1>500</h1>')
    }
    return sendFile(req, res, join(web, 'index.html'))
  }
  res.writeHead(404, { 'content-type': 'text/html' })
  res.end('<h1>404</h1>')
}

for (const port of [4971, 4972]) createServer(handle).listen(port)

// People in a party find each other here (see src/sync/local.ts).
const rooms = new Map()
createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*')
  const all = rooms.get(req.url) ?? rooms.set(req.url, new Set()).get(req.url)
  if (req.method === 'POST') {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      for (const r of all) r.write(`data: ${body}\n\n`)
      res.end()
    })
    return
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
  res.write(': hello\n\n')
  all.add(res)
  req.on('close', () => all.delete(res))
}).listen(4973)
