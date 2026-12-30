import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { t } from '../copy'
import type { FeedEvent, FeedItem, Member, PartyLike, Snapshot } from '../sync/party'
import {
  IconAd,
  IconArrowDown,
  IconChat,
  IconFilm,
  IconGauge,
  IconJump,
  IconPause,
  IconPlay,
  IconPlaylist,
  IconSend,
  IconShield,
  IconSmile,
  IconUserMinus,
  IconUserPlus,
  IconUserX,
} from './Icons'
import { ReactionBar } from './Reactions'
import { inkOn } from './ink'
import { usePresence } from './motion'

type ChatMsg = Extract<FeedItem, { type: 'chat' }>
type EventItem = Extract<FeedItem, { type: 'event' }>
type Row =
  | { kind: 'group'; key: string; from: string; name: string; color: string; ts: number; msgs: ChatMsg[] }
  | { kind: 'event'; key: string; item: EventItem }

const GROUP_MS = 3 * 60 * 1000

const rule = <IconShield size={14} />
const EVENT_ICON: Record<FeedEvent, ReactNode> = {
  joined: <IconUserPlus size={14} />,
  left: <IconUserMinus size={14} />,
  removed: <IconUserX size={14} />,
  ad: <IconAd size={14} />,
  play: <IconPlay size={14} />,
  pause: <IconPause size={14} />,
  seek: <IconJump size={14} />,
  media: <IconFilm size={14} />,
  rate: <IconGauge size={14} />,
  'pl-add': <IconPlaylist size={14} />,
  'pl-del': <IconPlaylist size={14} />,
  'chat-on': rule,
  'chat-off': rule,
  'control-on': rule,
  'control-off': rule,
  'seek-on': rule,
  'seek-off': rule,
  'media-on': rule,
  'media-off': rule,
  'react-on': rule,
  'react-off': rule,
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Show "@Name" as a highlight for everyone the message mentions. */
function withMentions(text: string, names: string[]): ReactNode {
  if (!names.length) return text
  const re = new RegExp(
    `(@(?:${names
      .sort((a, b) => b.length - a.length)
      .map(escape)
      .join('|')}))`,
    'g',
  )
  return text.split(re).map((part, i) =>
    i % 2 ? (
      <mark key={i} className="mention">
        {part}
      </mark>
    ) : (
      part
    ),
  )
}

/** The "@word" right before the cursor, if you are typing one. */
function mentionQuery(text: string, caret: number): { start: number; q: string } | null {
  const m = /(^|\s)@([^\s@]{0,24})$/.exec(text.slice(0, caret))
  return m ? { start: caret - m[2].length - 1, q: m[2].toLowerCase() } : null
}

/** Messages from the same person close together become one group, like in a messenger. */
function toRows(feed: FeedItem[]): Row[] {
  const out: Row[] = []
  for (const f of feed) {
    if (f.type === 'event') {
      out.push({ kind: 'event', key: f.id, item: f })
      continue
    }
    const last = out[out.length - 1]
    if (last?.kind === 'group' && last.from === f.from && f.ts - last.msgs[last.msgs.length - 1].ts < GROUP_MS) last.msgs.push(f)
    else out.push({ kind: 'group', key: f.id, from: f.from, name: f.name, color: f.color, ts: f.ts, msgs: [f] })
  }
  return out
}

const clock = (ts: number) => {
  try {
    return new Date(ts).toLocaleTimeString(t.lang, { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

type ChatProps = {
  party: PartyLike
  snap: Snapshot
  compact?: boolean
  /** Adds an emoji button next to the input (shown on phones, where the bar under the video is hidden). */
  reactions?: boolean
  /** What was written before, and where to keep it. The extension has two windows for one chat. */
  draft?: { text: string; save: (text: string) => void }
}

export function Chat({ party, snap, compact, reactions, draft }: ChatProps) {
  const { feed, selfId, members, can, policy } = snap
  const [text, write] = useState(draft?.text ?? '')
  const setText = (v: string) => {
    write(v)
    draft?.save(v)
  }
  const [tray, setTray] = useState(false)
  const [picked, setPicked] = useState<Member[]>([])
  const [query, setQuery] = useState<{ start: number; q: string } | null>(null)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  // After picking a name, put the cursor right behind it, before the next key press lands.
  const caretTo = useRef<number | null>(null)
  useLayoutEffect(() => {
    const pos = caretTo.current
    if (pos === null || !inputRef.current) return
    caretTo.current = null
    inputRef.current.setSelectionRange(pos, pos)
  }, [text])
  const others = members.filter((m) => !m.self)
  const suggestions = query ? others.filter((m) => m.name.toLowerCase().startsWith(query.q)).slice(0, 6) : []
  const lastSuggestions = useRef<Member[]>([])
  if (suggestions.length) lastSuggestions.current = suggestions
  const mentionPop = usePresence(suggestions.length > 0, 200)
  const shownSuggestions = suggestions.length ? suggestions : lastSuggestions.current

  // Names to highlight: everyone here now, plus whoever a message named before they left.
  const nameOf = useMemo(() => {
    const map = new Map<string, string>()
    for (const f of feed) if (f.type === 'chat') map.set(f.from, f.name)
    for (const m of members) map.set(m.id, m.name)
    return map
  }, [feed, members])
  const [unread, setUnread] = useState(0)
  const lastUnread = useRef(0)
  if (unread > 0) lastUnread.current = unread
  const unreadPop = usePresence(unread > 0, 200)
  const trayPop = usePresence(Boolean(reactions && tray && can.react), 200)
  const listRef = useRef<HTMLOListElement>(null)
  const stick = useRef(true)
  const { heard } = snap
  const seen = useRef(heard)
  const rows = useMemo(() => toRows(feed), [feed])

  // Follow new messages while you're at the bottom. If you scrolled up to read, count them instead.
  useLayoutEffect(() => {
    const el = listRef.current
    // A running total. The list itself stops growing at some point, and then its length says nothing.
    const added = heard - seen.current
    seen.current = heard
    if (!el) return
    if (stick.current) el.scrollTop = el.scrollHeight
    else if (added > 0) setUnread((n) => n + added)
  }, [feed, heard])

  useLayoutEffect(() => {
    const el = listRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const toBottom = () => {
    const el = listRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    stick.current = true
    setUnread(0)
  }

  const send = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim() || !can.chat) return
    const mentions = picked.filter((m) => text.includes('@' + m.name)).map((m) => m.id)
    party.chat(text, mentions)
    setText('')
    setPicked([])
    setQuery(null)
    stick.current = true
  }

  const pick = (m: Member) => {
    if (!query) return
    const caret = inputRef.current?.selectionStart ?? text.length
    const next = text.slice(0, query.start) + '@' + m.name + ' ' + text.slice(caret)
    caretTo.current = query.start + m.name.length + 2
    setText(next)
    setPicked((p) => [...p.filter((x) => x.id !== m.id), m])
    setQuery(null)
  }

  const listId = useId()
  const optionId = (i: number) => `${listId}-${i}`
  const current = Math.min(active, suggestions.length - 1)
  const chatOff = !can.chat
  const placeholder = chatOff ? (policy && !policy.allow.chat ? t.chatOff : t.chatMuted) : t.chatPlaceholder

  return (
    <section className={compact ? 'chat chat-compact' : 'chat'} aria-label={t.chat}>
      {!compact && <h2 className="side-title">{t.chat}</h2>}
      <div className="feed-wrap">
        <ol
          className="feed"
          ref={listRef}
          aria-live="polite"
          onScroll={(e) => {
            const el = e.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
            if (stick.current && unread) setUnread(0)
          }}
        >
          {rows.length === 0 && (
            <li className="feed-empty">
              <IconChat size={22} />
              <span>{t.chatEmpty}</span>
            </li>
          )}
          {rows.map((r) => {
            if (r.kind === 'event') {
              const f = r.item
              return (
                <li key={r.key} className="evt">
                  <span className="evt-icon" aria-hidden="true">
                    {EVENT_ICON[f.event]}
                  </span>
                  <span>{t.events[f.event](f.name, f.from === selfId, f.at)}</span>
                </li>
              )
            }
            const self = r.from === selfId
            return (
              <li key={r.key} className={self ? 'grp grp-self' : 'grp'}>
                {!self && (
                  <span className="avatar avatar-xs" style={{ background: r.color, color: inkOn(r.color) }} aria-hidden="true">
                    {r.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="grp-body">
                  <div className="grp-meta">
                    {self ? <span className="sr-only">{t.you}</span> : <b>{r.name}</b>}
                    <time dateTime={new Date(r.ts).toISOString()}>{clock(r.ts)}</time>
                  </div>
                  {r.msgs.map((m) => {
                    const names = (m.mentions ?? []).map((id) => nameOf.get(id)).filter((n): n is string => !!n)
                    const toMe = !self && !!m.mentions?.includes(selfId)
                    return (
                      <p key={m.id} className={toMe ? 'bubble bubble-mention' : 'bubble'}>
                        {withMentions(m.text, names)}
                      </p>
                    )
                  })}
                </div>
              </li>
            )
          })}
        </ol>
        {unreadPop.mounted && (
          <button
            type="button"
            className="btn btn-secondary btn-sm feed-new"
            data-leaving={unreadPop.leaving ? '' : undefined}
            onClick={toBottom}
          >
            <IconArrowDown size={15} />
            {t.newMessages} ({unread || lastUnread.current})
          </button>
        )}
      </div>
      {trayPop.mounted && (
        <div className="react-tray" data-leaving={trayPop.leaving ? '' : undefined}>
          <ReactionBar party={party} />
        </div>
      )}
      {mentionPop.mounted && shownSuggestions.length > 0 && (
        <ul id={listId} className="mention-list" role="listbox" aria-label={t.mention} data-leaving={mentionPop.leaving ? '' : undefined}>
          {shownSuggestions.map((m, i) => (
            // The focus stays in the field. The field says which entry is chosen.
            <li
              key={m.id}
              id={optionId(i)}
              role="option"
              aria-selected={i === current}
              className="mention-item"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(m)}
              onMouseEnter={() => setActive(i)}
            >
              <span className="avatar avatar-xs" style={{ background: m.color, color: inkOn(m.color) }} aria-hidden="true">
                {m.name.slice(0, 1).toUpperCase()}
              </span>
              {m.name}
            </li>
          ))}
        </ul>
      )}
      <form className="chat-form" onSubmit={send}>
        {reactions && can.react && (
          <button
            type="button"
            className="btn btn-ghost btn-icon chat-react-btn"
            aria-label={t.react}
            aria-expanded={tray}
            onClick={() => setTray((o) => !o)}
          >
            <IconSmile />
          </button>
        )}
        <label htmlFor="chat-input" className="sr-only">
          {t.chatPlaceholder}
        </label>
        <input
          id="chat-input"
          ref={inputRef}
          className="input"
          autoComplete="off"
          maxLength={500}
          placeholder={placeholder}
          disabled={chatOff}
          value={chatOff ? '' : text}
          role="combobox"
          aria-expanded={suggestions.length > 0}
          aria-controls={suggestions.length ? listId : undefined}
          aria-activedescendant={suggestions.length ? optionId(current) : undefined}
          aria-autocomplete="list"
          onChange={(e) => {
            setText(e.target.value)
            setQuery(mentionQuery(e.target.value, e.target.selectionStart ?? e.target.value.length))
            setActive(0)
          }}
          onKeyDown={(e) => {
            if (!suggestions.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : suggestions.length - 1)) % suggestions.length)
            } else if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              pick(suggestions[current])
            } else if (e.key === 'Escape') setQuery(null)
          }}
          onBlur={() => setQuery(null)}
        />
        <button
          className="btn btn-primary btn-icon"
          type="submit"
          aria-label={t.send}
          data-tip={t.send}
          data-tip-up
          disabled={chatOff || !text.trim()}
        >
          <IconSend />
        </button>
      </form>
    </section>
  )
}
