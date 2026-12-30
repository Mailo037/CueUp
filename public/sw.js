// CueUp service worker: makes the app installable and opens fast on repeat visits.
// Pages: network first, cached copy when offline. Hashed build files: cache first.
// It also streams files from someone else's computer to the player (see src/lib/stream.ts).
const CACHE = 'cueup-v2'
const FILE = '/__cueup/file/'
/** Same piece size as src/sync/files.ts, so each read is one piece. */
const PIECE = 512 * 1024
const READ_TIMEOUT = 90000

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await c.addAll(['/', '/manifest.webmanifest', '/icons/icon-192.png'])
      // The page is nothing without its script and style, and those were loaded before we were here.
      const html = await (await c.match('/')).text()
      await c.addAll([...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]))])
    }),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// The page pings while it streams, which keeps this worker awake.
// After a hard reload it asks us to take over again.
self.addEventListener('message', (e) => {
  if (e.data && e.data.t === 'claim') e.waitUntil(self.clients.claim())
})

const isHtml = (res) => (res.headers.get('content-type') || '').includes('text/html')
const keep = (key, res) => {
  const copy = res.clone()
  caches.open(CACHE).then((c) => c.put(key, copy))
  return res
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  if (url.pathname.startsWith(FILE)) {
    e.respondWith(streamFile(req, url))
    return
  }

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        // Only the app itself. An error page or a download would break the next start.
        .then((res) => (res.ok && !res.redirected && isHtml(res) ? keep('/', res) : res))
        .catch(async () => (await caches.match('/')) || Response.error()),
    )
    return
  }

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    // A page in place of a script means: this file is gone since the last release.
    const good = (res) => res.ok && !isHtml(res)
    e.respondWith(
      caches.match(req).then(async (hit) => {
        if (hit) return hit
        let res = await fetch(req)
        // The browser may remember that it was gone, although it is back after a rollback.
        if (!good(res)) res = await fetch(req, { cache: 'reload' })
        return good(res) ? keep(req, res) : res
      }),
    )
  }
})

/** Only film and sound. The name and type come from someone else, and this is our own address. */
const MEDIA_TYPE = /^((video|audio)\/[a-z0-9.+-]{1,80}|application\/octet-stream)$/

/** Answer the player's range request with bytes the page fetches from the file's owner. */
async function streamFile(req, url) {
  // For the player only, never as a page of its own.
  if (req.mode === 'navigate' || !['', 'video', 'audio'].includes(req.destination)) return new Response(null, { status: 403 })
  const [tab, key] = url.pathname.slice(FILE.length).split('/')
  const size = Number(url.searchParams.get('size'))
  const asked = url.searchParams.get('type') || ''
  const type = MEDIA_TYPE.test(asked) ? asked : 'application/octet-stream'
  if (!tab || !key || !Number.isSafeInteger(size) || size <= 0) return new Response(null, { status: 400 })

  const range = req.headers.get('range')
  let start = 0
  let end = size - 1
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim())
  if (m) {
    if (m[1] === '') start = Math.max(0, size - Number(m[2] || 0))
    else {
      start = Number(m[1])
      if (m[2] !== '') end = Math.min(size - 1, Number(m[2]))
    }
  }
  if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })

  const windows = await self.clients.matchAll({ type: 'window' })
  let pos = start
  const body = new ReadableStream({
    async pull(ctl) {
      const upTo = Math.min(end + 1, (Math.floor(pos / PIECE) + 1) * PIECE)
      const buf = await read(windows, { tab, key, start: pos, end: upTo })
      if (!buf || !buf.byteLength) {
        ctl.error(new Error('read failed'))
        return
      }
      ctl.enqueue(new Uint8Array(buf))
      pos += buf.byteLength
      if (pos > end) ctl.close()
    },
  })
  const headers = {
    'Content-Type': type,
    'Content-Length': String(end - start + 1),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  }
  if (!m) return new Response(body, { status: 200, headers })
  return new Response(body, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}` } })
}

/** Ask the page that owns this stream for some bytes. Every tab hears it, only the right one answers. */
function read(windows, msg) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), READ_TIMEOUT)
    for (const w of windows) {
      const ch = new MessageChannel()
      ch.port1.onmessage = (ev) => {
        clearTimeout(timer)
        resolve((ev.data && ev.data.buf) || null)
      }
      w.postMessage({ t: 'cueup-read', ...msg }, [ch.port2])
    }
  })
}
