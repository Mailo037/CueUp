import { useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { t } from '../copy'
import type { FeedEvent, FeedItem, PartyLike } from '../sync/party'
import {
  IconArrowDown,
  IconChat,
  IconFilm,
  IconGauge,
  IconJump,
  IconPause,
  IconPlay,
  IconSend,
  IconSmile,
  IconUserMinus,
  IconUserPlus,
} from './Icons'
import { ReactionBar } from './Reactions'
import { inkOn } from './ink'

type ChatMsg = Extract<FeedItem, { type: 'chat' }>
type EventItem = Extract<FeedItem, { type: 'event' }>
type Row =
  | { kind: 'group'; key: string; from: string; name: string; color: string; ts: number; msgs: ChatMsg[] }
  | { kind: 'event'; key: string; item: EventItem }

const GROUP_MS = 3 * 60 * 1000

const EVENT_ICON: Record<FeedEvent, ReactNode> = {
  joined: <IconUserPlus size={14} />,
  left: <IconUserMinus size={14} />,
  play: <IconPlay size={14} />,
  pause: <IconPause size={14} />,
  seek: <IconJump size={14} />,
  media: <IconFilm size={14} />,
  rate: <IconGauge size={14} />,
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

/** `reactions` adds an emoji button next to the input (shown on phones, where the bar under the video is hidden). */
export function Chat({
  party,
  feed,
  selfId,
  compact,
  reactions,
}: {
  party: PartyLike
  feed: FeedItem[]
  selfId: string
  compact?: boolean
  reactions?: boolean
}) {
  const [text, setText] = useState('')
  const [tray, setTray] = useState(false)
  const [unread, setUnread] = useState(0)
  const listRef = useRef<HTMLOListElement>(null)
  const stick = useRef(true)
  const seen = useRef(feed.length)
  const rows = useMemo(() => toRows(feed), [feed])

  // Follow new messages while you're at the bottom. If you scrolled up to read, count them instead.
  useLayoutEffect(() => {
    const el = listRef.current
    const added = feed.slice(seen.current).filter((f) => f.type === 'chat' && f.from !== selfId).length
    seen.current = feed.length
    if (!el) return
    if (stick.current) el.scrollTop = el.scrollHeight
    else if (added) setUnread((n) => n + added)
  }, [feed, selfId])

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
    if (!text.trim()) return
    party.chat(text)
    setText('')
    stick.current = true
  }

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
                  {r.msgs.map((m) => (
                    <p key={m.id} className="bubble">
                      {m.text}
                    </p>
                  ))}
                </div>
              </li>
            )
          })}
        </ol>
        {unread > 0 && (
          <button type="button" className="btn btn-secondary btn-sm feed-new" onClick={toBottom}>
            <IconArrowDown size={15} />
            {t.newMessages} ({unread})
          </button>
        )}
      </div>
      {reactions && tray && (
        <div className="react-tray">
          <ReactionBar party={party} />
        </div>
      )}
      <form className="chat-form" onSubmit={send}>
        {reactions && (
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
          className="input"
          autoComplete="off"
          maxLength={500}
          placeholder={t.chatPlaceholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          className="btn btn-primary btn-icon"
          type="submit"
          aria-label={t.send}
          data-tip={t.send}
          data-tip-up
          disabled={!text.trim()}
        >
          <IconSend />
        </button>
      </form>
    </section>
  )
}
