import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { t } from '../copy'
import type { FeedItem, Party } from '../sync/party'
import { IconSend } from './Icons'

export function Chat({ party, feed, selfId }: { party: Party; feed: FeedItem[]; selfId: string }) {
  const [text, setText] = useState('')
  const listRef = useRef<HTMLOListElement>(null)
  const stick = useRef(true)

  useLayoutEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [feed.length])

  const send = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    party.chat(text)
    setText('')
    stick.current = true
  }

  return (
    <section className="chat" aria-label={t.chat}>
      <h2 className="side-title">{t.chat}</h2>
      <ol
        className="feed"
        ref={listRef}
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        {feed.length === 0 && <li className="feed-empty">{t.chatEmpty}</li>}
        {feed.map((f) =>
          f.type === 'chat' ? (
            <li key={f.id} className={f.from === selfId ? 'msg msg-self' : 'msg'}>
              <span className="msg-name" style={{ color: f.color }}>
                {f.from === selfId ? t.you : f.name}
              </span>
              <span className="msg-text">{f.text}</span>
            </li>
          ) : (
            <li key={f.id} className="evt">
              <span className="evt-dot" style={{ background: f.color }} />
              {t.events[f.event](f.name, f.from === selfId, f.at)}
            </li>
          ),
        )}
      </ol>
      <form className="chat-form" onSubmit={send}>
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
        <button className="btn btn-primary btn-icon" type="submit" aria-label={t.send} disabled={!text.trim()}>
          <IconSend />
        </button>
      </form>
    </section>
  )
}
