// Is this the page the party watches? Everyone's address looks a bit different: another language,
// a time stamp, tracking, their own session.
import { withoutJoin } from '../../src/lib/links'
import { youTubeId, type Media } from '../../src/lib/media'

const NOISE =
  /^(t|time|start|pos|position|playhead|offset|progress|resume|autoplay|muted|volume|lang|language|locale|hl|gl|ref|referrer|si|pp|feature|trackid|tctx|session|sid|token|utm_.*|fbclid|gclid|mc_.*)$/i
const LOCALE = /^\/[a-z]{2}(?:[-_][a-z]{2})?(?=\/|$)/i

const parse = (url: string): URL | null => {
  try {
    return new URL(withoutJoin(url))
  } catch {
    return null
  }
}
const hostKey = (u: URL) => u.hostname.replace(/^(www|m|mobile)\./, '')
const pathKey = (u: URL) => u.pathname.replace(LOCALE, '').replace(/\/+$/, '')
/** Some sites keep the whole route behind the "#". */
const routeKey = (u: URL) => (/^#!?\//.test(u.hash) ? u.hash.replace(/\?.*$/, '') : '')

/** maybe: one address says more than the other, like "?ep=2" where the other says nothing. */
export type Match = 'same' | 'maybe' | 'other'

/** Do two addresses show the same thing? */
export function compare(a: string, b: string): Match {
  if (a === b) return 'same'
  const x = parse(a)
  const y = parse(b)
  if (!x || !y) return 'other'
  const idA = youTubeId(x)
  const idB = youTubeId(y)
  if (idA || idB) return idA === idB ? 'same' : 'other'
  if (hostKey(x) !== hostKey(y) || pathKey(x) !== pathKey(y) || routeKey(x) !== routeKey(y)) return 'other'
  let match: Match = 'same'
  for (const k of new Set([...x.searchParams.keys(), ...y.searchParams.keys()])) {
    const [v, w] = [x.searchParams.get(k), y.searchParams.get(k)]
    if (v === w || NOISE.test(k)) continue
    if (v !== null && w !== null) return 'other'
    match = 'maybe'
  }
  return match
}

/** Can a tab with this address play what the party watches? */
export function shows(url: string, media: Media | null): Match {
  if (!media || media.kind === 'local') return 'other'
  if (media.kind !== 'youtube') return compare(url, media.url)
  const u = parse(url)
  return u && youTubeId(u) === media.id ? 'same' : 'other'
}

export const hostOf = (url: string) => parse(url)?.hostname.replace(/^www\./, '') ?? ''

/** What the party watches when it follows this tab. */
export function pageMedia(url: string, before?: Media | null): Media {
  const clean = withoutJoin(url)
  // A YouTube party that started on the website stays one its people without the extension can follow.
  const id = before?.kind === 'youtube' ? youTubeId(new URL(clean)) : null
  if (id) return { kind: 'youtube', id, url: `https://www.youtube.com/watch?v=${id}` }
  return { kind: 'page', url: clean, host: hostOf(clean) }
}
