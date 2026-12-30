// How a page gives away that its player shows an ad. No page tells us directly, but nearly all of
// them tell the viewer: with a class on the player, a label, a countdown, a skip button, or
// Google's ad frame on top of the video.
//
// The word lists work without a page, so tests/adsigns.test.ts can go through them.
import { area, findAll, overlap, parentOf, shadowOf, visible, within } from './dom'

// ---------------------------------------------------------------- words

const AD =
  'ads?|adverts?|advertisements?|advertising|commercials?|werbung|werbespots?|werbepause|werbeblock|anzeigen?|reklame|reklamy?|reklama|publicités?|pub|annonces?|publicidad|anuncios?|anúncios?|pubblicità|annunci[o]?|advertenties?|mainos|mainokset|annonser?'
/** "pub" is French for ad, and where English people drink. "Anzeige" is also a report to the police. */
const AD_CLEAR = AD.replace('pub|', '')
const AD_AFTER = AD_CLEAR.replace('anzeigen?|', '')
const start = '(?<![\\p{L}\\p{N}])'
const end = '(?![\\p{L}\\p{N}])'
const word = (w: string) => `${start}(?:${w})${end}`
const re = (s: string) => new RegExp(s, 'iu')

const SECONDS = 's|sek|sec|secs|seconds?|sekunden?|secondes?|segundos?|secondi|seconden'
const STRONG = [
  // "Skip ad", "Werbung überspringen", "Passer l'annonce"
  re(
    `${word('skip|überspringen?|überspringe|passer|ignorer|saltar|omitir|pular|salta|overslaan|pomiń|hoppa över')}.{0,24}${word(AD_CLEAR)}`,
  ),
  re(`${word('passer|ignorer')}.{0,24}${word('pub')}`),
  re(`${word(AD_CLEAR)}.{0,24}${word('skip|überspringen?|overslaan')}`),
  // "Ad 1 of 3", "Werbung 2/4"
  re(`${word(AD)}\\W{0,4}\\d{1,2}\\s?(?:of|von|/|sur|de|di|van|z|av)\\s?\\d{1,2}(?!\\d)`),
  re(`(?<!\\d)\\d{1,2}\\s?(?:of|von|/|sur|de|di|van|z|av)\\s?\\d{1,2}\\W{0,4}${word(AD)}`),
  // "Werbung · 0:23", "Ad ends in 12 seconds", "Noch 12 Sekunden Werbung"
  re(`${word(AD)}\\D{0,28}(?:\\d{1,2}:\\d{2}|\\d{1,3}\\s?(?:${SECONDS}))(?![\\p{L}\\p{N}:])`),
  re(`(?:\\d{1,2}:\\d{2}|\\d{1,3}\\s?(?:${SECONDS}))\\W{1,4}(?:bis |of |der |la )?${word(AD)}`),
  // "Der Film geht nach der Werbung weiter", "Your video will resume after the ads"
  re(
    `${word('after|nach|après|después de|dopo|na')}\\s(?:the |this |der |dieser |einer |la |las |los |el |le |les |de )?(?:short |kurzen )?${word(AD_AFTER)}`,
  ),
]
/** Nothing but the label. "Anzeige" is missing on purpose: in player settings it means "display". */
const LABEL = re(`^\\W*(?:${AD_AFTER})\\W*$`)
/** On a button this stands for audio description. */
const AUDIO_DESCRIPTION = /^\W*AD\W*$/
/** Unless it counts: "AD 1 of 2", "AD 0:23", and nothing else around it. */
const AD_COUNTS = /^\W*AD\W*(?:\d{1,2}:\d{2}|\d{1,3}\s?s(?:ec)?|\d{1,2}\s?(?:of|von|\/)\s?\d{1,2})\W*$/
const LABEL_WEAK = re(`^\\W*(?:${AD}|sponsored|gesponsert|sponsorisé|patrocinado)\\W*$`)

/** strong: this text only makes sense during an ad. label: it says "ad", which a banner can do too. */
export function readText(text: string): 'strong' | 'label' | 'weak' | null {
  const s = text.replace(/\s+/g, ' ').trim()
  if (s.length < 2 || s.length > 90) return null
  if (STRONG.some((r) => r.test(s))) return 'strong'
  if (AUDIO_DESCRIPTION.test(s)) return null
  if (LABEL.test(s)) return 'label'
  return LABEL_WEAK.test(s) ? 'weak' : null
}

const AD_WORDS = new Set([
  'ad',
  'ads',
  'advert',
  'advertisement',
  'advertising',
  'adbreak',
  'commercial',
  'commercials',
  'werbung',
  'preroll',
  'midroll',
  'linearad',
])
/** "has", "is", "in" and "on" are missing on purpose: "has-ads" only says that this site has some. */
const ON_WORDS = new Set([
  'playing',
  'showing',
  'active',
  'activated',
  'break',
  'running',
  'visible',
  'started',
  'interrupting',
  'mode',
  'playback',
  'flag',
  'state',
  'plays',
])
const OFF_WORDS = new Set(
  'no not non without end ended ending complete completed finished inactive disabled hidden blocked blocker block free off allowed enabled support supported idle paused init ready container wrapper slot banner unit placeholder size loaded resuming marker markers cue cues'.split(
    ' ',
  ),
)

/** "vjs-ad-playing", "isAdShowing", "Player_adBreak__x3f" -> its words */
const words = (token: string) =>
  token
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)

/** Does a class like "ad-showing" on the player say that an ad is on? */
export function readClass(token: string): boolean {
  const w = words(token)
  return w.some((x) => AD_WORDS.has(x)) && w.some((x) => ON_WORDS.has(x)) && !w.some((x) => OFF_WORDS.has(x))
}

const YES = new Set(['true', '1', 'yes', 'playing', 'active', 'showing', 'on', 'started'])
/** data-ad-playing="true", data-state="ad" */
export function readData(name: string, value: string): boolean {
  const w = words(name.replace(/^data-/, ''))
  const v = value.trim().toLowerCase()
  if (w.some((x) => OFF_WORDS.has(x) && x !== 'state')) return false
  if (w.some((x) => AD_WORDS.has(x))) return w.some((x) => ON_WORDS.has(x)) && YES.has(v)
  return w.some((x) => x === 'state' || x === 'mode' || x === 'status') && (v === 'ad' || v === 'ads' || readClass(v))
}

// ---------------------------------------------------------------- the page

/** Players that mark ads in their own way. */
const KNOWN = [
  '.ad-showing', // YouTube
  '.ad-interrupting',
  '.jw-flag-ads', // JW Player
  '.vjs-ad-playing', // Video.js
  '.bmpui-ui-ads-status:not(.bmpui-hidden)', // Bitmovin, inside its controls
  '.theoplayer-ad-playing',
  '.plyr--ad-playing',
].join(',')
/** Labels inside the player that only exist, or are only visible, during an ad. */
const KNOWN_INSIDE = [
  '[data-a-target="video-ad-label"]', // Twitch
  '[data-a-target="video-ad-countdown"]',
  '.ytp-ad-player-overlay',
  '.ytp-ad-skip-button',
  '.videoAdUi', // Google IMA, drawn into the page
  '.bmpui-ui-ads-status:not(.bmpui-hidden)',
  '.ima-ad-container video',
].join(',')

const AD_HOSTS =
  /(^|\.)(imasdk\.googleapis\.com|doubleclick\.net|googlesyndication\.com|2mdn\.net|fwmrm\.net|adform\.net|adnxs\.com|teads\.tv|smartadserver\.com|spotxchange\.com|yieldlab\.net|adsrvr\.org|serving-sys\.com|adition\.com)$/i

function adFrame(f: HTMLIFrameElement): boolean {
  try {
    return AD_HOSTS.test(new URL(f.src).hostname)
  } catch {
    return false
  }
}

/** The box around the video that belongs to the player: its controls and overlays, but not the page. */
export function playerOf(video: Element): Element {
  let size = area(video)
  let box = video
  for (let up = parentOf(video), i = 0; up && up !== document.body && up !== document.documentElement && i < 14; up = parentOf(up), i++) {
    // Hidden or collapsed wrappers don't tell anything.
    if (area(up) > (size || innerWidth * innerHeight) * 1.6) break
    // The page hides the film during an ad: the first box with a size stands for it.
    size ||= area(up)
    box = up
  }
  return box
}

export type Signs = {
  /** The player says it itself, or a text that only makes sense during an ad is on the video. */
  sure: boolean
  /** A label that says "ad" and nothing else. */
  label: boolean
  /** An ad frame lies on the video. Some players leave it there all the time. */
  frame: boolean
  /** A picture or frame on part of the video: a banner while the film goes on. */
  banner: boolean
}

const MAX_TEXTS = 600
/** What people say in a film is no sign. */
const SUBTITLES = /caption|subtitle|untertitel|timedtext|text-?track|\bcue/i
/** A button called "Werbung" leads somewhere. The label of an ad is no button. */
const CONTROLS = 'button, a, select, [role^="menu"], [role="button"], [role="switch"], [role="option"], [role="tab"]'

/** What the page shows around this video right now. */
export function lookAround(video: HTMLVideoElement): Signs {
  const out: Signs = { sure: false, label: false, frame: false, banner: false }
  const box = playerOf(video)
  let inside = true
  for (let el: Element | null = video, i = 0; el && i < 16; el = parentOf(el), i++) {
    if (el === document.documentElement) break
    if (el.matches(KNOWN)) return { ...out, sure: true }
    if (el === document.body) break
    // Further out it's the page that talks, not the player.
    if (!inside) continue
    if (el === box) inside = false
    for (const c of el.classList) if (readClass(c)) return { ...out, sure: true }
    for (const a of el.attributes) if (a.name.startsWith('data-') && readData(a.name, a.value)) return { ...out, sure: true }
  }
  const on = (el: Element) => visible(el) && overlap(el, video) > 0.5
  if (findAll(KNOWN_INSIDE, box === video ? undefined : box).some(on)) return { ...out, sure: true }

  for (const f of findAll<HTMLIFrameElement>('iframe', box === video ? undefined : box)) {
    if (!visible(f)) continue
    const share = overlap(video, f)
    if (share > 0.5 && adFrame(f)) out.frame = true
    else if (share > 0.02 && share <= 0.5) out.banner = true
  }
  if (box === video) return out

  let left = MAX_TEXTS
  const check = (text: string, el: Element) => {
    const found = readText(text)
    if (!found || !on(el)) return
    if (found === 'strong') out.sure = true
    else if (found === 'label' && !isControl(el)) out.label = true
  }
  const isControl = (el: Element) => {
    for (let x: Element | null = el; x && x !== box; x = parentOf(x)) if (x.matches(CONTROLS)) return true
    return false
  }
  const read = (root: Node) => {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) =>
      // "captions-on" can also stand on the player itself.
      n instanceof Element && (SUBTITLES.test(n.getAttribute('class') ?? '') || SUBTITLES.test(n.id)) && !within(video, n)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
    )
    for (let n: Node | null = walk.currentNode; n && left > 0 && !out.sure; n = walk.nextNode()) {
      if (n instanceof Text) {
        if (!n.data.trim() || !n.parentElement || /^(script|style|noscript|template)$/.test(n.parentElement.localName)) continue
        left--
        check(n.data, n.parentElement)
        // "Werbung" and "0:23" are often two elements side by side.
        const around = n.parentElement.parentElement
        if (around && around !== box && AUDIO_DESCRIPTION.test(n.data) && AD_COUNTS.test(around.textContent ?? ''))
          out.sure ||= on(around) && !isControl(n.parentElement)
        if (!out.sure && out.label && around && around !== box && (around.textContent ?? '').length < 90)
          check(around.textContent ?? '', around)
      } else if (n instanceof Element) {
        const said = n.getAttribute('aria-label')
        if (said) check(said, n)
        if (n instanceof HTMLImageElement && overlap(video, n) > 0.02 && visible(n)) out.banner = true
        const inner = shadowOf(n)
        if (inner) read(inner)
      }
    }
  }
  read(box)
  return out
}
