import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { t } from '../copy'
import { normalizeCode } from '../lib/code'
import { hostFromQuery, mediaFromQuery, pageJoinUrl, roomPath, roomUrl } from '../lib/links'
import { mediaLabel, type Media } from '../lib/media'
import { useVideoTitle } from '../lib/meta'
import { native } from '../lib/native'
import { KEYS, load, loadName, save, saveName, updateName } from '../lib/storage'
import { timecode } from '../lib/time'
import { COLORS, type Party, type Snapshot } from '../sync/party'
import { Chat } from './Chat'
import { Guard } from './Crash'
import { DesignPicker } from './DesignPicker'
import { FileButton, takePendingFile } from './FilePick'
import { DeniedToast, HostSettings, SecretCode } from './Host'
import { IconChat, IconCheck, IconCopy, IconExternal, IconLeave, IconPlaylist, IconShare, IconSkipNext, IconSwap } from './Icons'
import { inkOn } from './ink'
import {
  exitFocus,
  MAX_BOTTOM_CHAT,
  MAX_SIDE_W,
  MAX_STAGE_H,
  MIN_BOTTOM_CHAT,
  MIN_SIDE_W,
  MIN_STAGE_H,
  resetBottomChat,
  resetSideWidth,
  resetStageHeight,
  setBottomChat,
  setSideWidth,
  setStageHeight,
  useLayout,
  type LayoutState,
} from './layout'
import { LayoutPicker } from './LayoutPicker'
import { Logo } from './Logo'
import { usePresence, withViewTransition } from './motion'
import { People } from './People'
import { Player } from './Player'
import { Playlist } from './Playlist'
import { ReactionBar } from './Reactions'
import { linkProps, navigate } from './router'
import { Splitter } from './Splitter'
import { useLink } from './useLink'
import { useParty, useSnapshot, type Me } from './useParty'

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => (typeof matchMedia === 'function' ? matchMedia('(max-width: 960px)').matches : false))
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const mq = matchMedia('(max-width: 960px)')
    const onChange = () => setNarrow(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return narrow
}

function loadMe(): Me | null {
  const name = loadName()
  if (!name) return null
  return { name, color: myColor() }
}

function myColor(): string {
  let c = load(KEYS.color)
  if (!c || !COLORS.includes(c)) {
    c = COLORS[Math.floor(Math.random() * COLORS.length)]
    save(KEYS.color, c)
  }
  return c
}

export function Room({ rawCode, search }: { rawCode: string; search: string }) {
  const code = normalizeCode(rawCode)
  const [initial] = useState(() => mediaFromQuery(search))
  const [me, setMe] = useState<Me | null>(loadMe)
  const narrow = useNarrow()
  const layoutState = useLayout()
  // ?new=1: you just started this party somewhere else (the extension) and become its host.
  const [host] = useState(() => {
    const q = new URLSearchParams(search)
    const create = q.has('new')
    if (create) {
      // Don't keep it in the address bar, where someone could copy it.
      q.delete('new')
      const rest = q.toString()
      history.replaceState(null, '', location.pathname + (rest ? '?' + rest : ''))
    }
    return { link: hostFromQuery(search), create }
  })
  const { party, failed } = useParty(code ?? '', code ? me : null, initial, host)
  const snap = useSnapshot(party)

  const incomingChats = snap?.heard ?? 0
  const chatVisible = narrow || layoutState.layout !== 'focus'
  const [seenChats, setSeenChats] = useState(0)
  useEffect(() => {
    if (chatVisible) setSeenChats(incomingChats)
  }, [chatVisible, incomingChats])
  const unreadChat = chatVisible ? 0 : Math.max(0, incomingChats - seenChats)

  if (!code) return <Message text={t.badRoom} />
  if (!me)
    return (
      <NameGate
        code={code}
        media={initial?.media ?? null}
        onDone={(name, remember) => {
          saveName(name, remember)
          withViewTransition(() => setMe({ name, color: myColor() }))
        }}
      />
    )
  if (failed) return <Message text={t.connectFailed} />
  if (snap?.removed) return <Message text={snap.removed === 'banned' ? t.banned : t.kicked} />

  const roomClass = narrow ? 'page room' : `page room room-${layoutState.layout}`

  return (
    <div className={roomClass}>
      <header className="topbar">
        <Logo />
        <Ticket code={code} />
        <div className="topbar-end">
          {snap && <ShareButtons code={code} media={snap.state.media} fp={snap.host.fp} />}
          {party && snap?.host.me && <HostSettings party={party} snap={snap} />}
          {!narrow && <LayoutPicker unread={unreadChat} />}
          <DesignPicker />
          <button type="button" className="btn btn-ghost btn-icon" aria-label={t.leave} data-tip={t.leave} onClick={() => navigate('/')}>
            <IconLeave />
          </button>
        </div>
      </header>
      {party && snap ? (
        <RoomBody
          party={party}
          snap={snap}
          code={code}
          narrow={narrow}
          layoutState={layoutState}
          unreadChat={unreadChat}
          onRename={updateName}
        />
      ) : (
        <main className="room-main">
          <p className="loading">{t.connecting}</p>
        </main>
      )}
    </div>
  )
}

function RoomBody({
  party,
  snap,
  code,
  narrow,
  layoutState,
  unreadChat,
  onRename,
}: {
  party: Party
  snap: Snapshot
  code: string
  narrow: boolean
  layoutState: LayoutState
  unreadChat: number
  onRename: (n: string) => void
}) {
  const media = snap.state.media
  const mediaTitle = useVideoTitle(media)
  const [changing, setChanging] = useState(false)
  const [peopleOpen, setPeopleOpen] = useState(false)
  const [playlistOpen, setPlaylistOpen] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const splitRef = useRef<HTMLDivElement>(null)
  const dragStart = useRef(0)

  // Keep the address bar pointing at the current video, so copying it always works.
  useEffect(() => {
    const path = roomPath(code, media, 0, snap.host.fp)
    if (location.pathname + location.search !== path) history.replaceState(null, '', path)
  }, [code, media, snap.host.fp])

  // A file picked on the start page: share it now that the party is up.
  useEffect(() => {
    const f = takePendingFile()
    if (f) party.shareFile(f)
  }, [party])

  const owner = media?.kind === 'local' ? snap.members.find((m) => m.dev === media.dev) : undefined
  const nextItem = party.nextPlaylistItem()
  const waitingForMe = snap.held && snap.ads.some((a) => a.self)
  const { layout, sideWidth, stageHeight, bottomChat } = layoutState
  const isSide = !narrow && (layout === 'right' || layout === 'left')
  const isBottom = !narrow && layout === 'bottom'
  const isFocus = !narrow && layout === 'focus'

  const changePop = usePresence(Boolean(changing && media && snap.can.media), 200)
  const stagePlaylistPop = usePresence(!isBottom && (!narrow || playlistOpen), 200)
  const peoplePop = usePresence(peopleOpen, 200)
  const invitePop = usePresence(snap.status === 'alone', 220)
  const trouble = snap.status === 'offline' || snap.status === 'blocked' ? snap.status : null

  const maxSidePx = () => {
    const w = mainRef.current?.clientWidth ?? 1200
    return Math.min(MAX_SIDE_W, Math.max(MIN_SIDE_W, w - 376))
  }

  const mainStyle = narrow
    ? undefined
    : ({
        '--side-w': `${sideWidth}px`,
        '--stage-h': `${stageHeight}%`,
        '--bottom-chat': `${bottomChat}%`,
      } as CSSProperties)

  return (
    <main className="room-main" ref={mainRef} style={mainStyle}>
      <section className="stage">
        {!media ? (
          <div className="screen screen-empty">
            <div className="empty">
              <h1 className="display empty-title">{t.noVideoTitle}</h1>
              <p>{t.noVideoBody}</p>
              {snap.can.media ? (
                <ChangeVideo party={party} onDone={() => {}} autoFocus={!narrow} />
              ) : (
                <p className="note">{t.denied.media}</p>
              )}
            </div>
          </div>
        ) : media.kind === 'page' ? (
          <PageParty media={media} code={code} fp={snap.host.fp} />
        ) : (
          <Guard part>
            <Player party={party} snap={snap} media={media} source={snap.source} owner={owner?.name} />
          </Guard>
        )}

        <div className="stage-bar">
          <div className="stage-info">
            <Status party={party} snap={snap} />
            {media && (
              <p className="now-playing">
                {waitingForMe ? t.ads.self : mediaTitle}
                {!waitingForMe && media.kind === 'local' && (
                  <span className="now-from">{snap.source?.state === 'mine' ? t.file.fromYou : owner ? t.file.from(owner.name) : ''}</span>
                )}
              </p>
            )}
          </div>
          {media && snap.can.react && <ReactionBar party={party} />}
          <button
            type="button"
            className="faces-btn"
            aria-label={t.people}
            aria-expanded={peopleOpen}
            onClick={() => {
              setPeopleOpen((o) => !o)
              setPlaylistOpen(false)
            }}
          >
            {snap.members.slice(0, 3).map((m) => (
              <span key={m.id} className="avatar avatar-xs" style={{ background: m.color, color: inkOn(m.color) }} aria-hidden="true">
                {m.name.slice(0, 1).toUpperCase()}
              </span>
            ))}
            {snap.members.length > 3 && <span className="faces-more">+{snap.members.length - 3}</span>}
          </button>
          <div className="stage-actions">
            {narrow && (
              <button
                type="button"
                className="btn btn-ghost btn-sm playlist-btn"
                aria-label={t.playlist}
                aria-expanded={playlistOpen}
                onClick={() => {
                  setPlaylistOpen((o) => !o)
                  setPeopleOpen(false)
                }}
              >
                <IconPlaylist size={16} />
                {snap.playlist.length > 0 && <span className="count">{snap.playlist.length}</span>}
              </button>
            )}
            {nextItem && snap.can.media && (
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm next-btn"
                aria-label={t.playlistNext}
                data-tip={t.playlistNext}
                onClick={() => party.playNext()}
              >
                <IconSkipNext size={16} />
              </button>
            )}
            {media && snap.can.media && (
              <button
                type="button"
                className="btn btn-ghost btn-sm change-btn"
                aria-label={t.changeVideo}
                aria-expanded={changing}
                onClick={() => setChanging((c) => !c)}
              >
                <IconSwap size={16} />
                <span className="change-label">{t.changeVideo}</span>
              </button>
            )}
            {isFocus && (
              <button type="button" className="btn btn-secondary btn-sm focus-chat-btn" onClick={() => exitFocus()}>
                <IconChat size={16} />
                <span>{t.openChat}</span>
                {unreadChat > 0 && <span className="count-badge">{unreadChat > 99 ? '99+' : unreadChat}</span>}
              </button>
            )}
          </div>
        </div>
        {changePop.mounted && (
          <ChangeVideo party={party} onDone={() => setChanging(false)} autoFocus={!narrow} leaving={changePop.leaving} />
        )}
        {stagePlaylistPop.mounted && (
          <Guard part>
            <Playlist party={party} snap={snap} leaving={stagePlaylistPop.leaving} />
          </Guard>
        )}
        <DeniedToast denied={snap.denied} />
      </section>

      {isSide && (
        <Splitter
          orientation="vertical"
          className="room-splitter"
          value={sideWidth}
          min={MIN_SIDE_W}
          max={MAX_SIDE_W}
          onStart={() => {
            dragStart.current = Math.min(sideWidth, maxSidePx())
          }}
          onMove={(dx) => {
            const next = layout === 'right' ? dragStart.current - dx : dragStart.current + dx
            setSideWidth(Math.min(maxSidePx(), next))
          }}
          onStep={(step) => {
            const next = layout === 'right' ? sideWidth - step * 24 : sideWidth + step * 24
            setSideWidth(Math.min(maxSidePx(), next))
          }}
          onReset={resetSideWidth}
        />
      )}

      {isBottom && (
        <Splitter
          orientation="horizontal"
          className="room-splitter"
          value={stageHeight}
          min={MIN_STAGE_H}
          max={MAX_STAGE_H}
          onStart={() => {
            dragStart.current = stageHeight
          }}
          onMove={(dy) => {
            const h = mainRef.current?.clientHeight || 680
            setStageHeight(dragStart.current + (dy / h) * 100)
          }}
          onStep={(step) => setStageHeight(stageHeight + step * 3)}
          onReset={resetStageHeight}
        />
      )}

      {!isFocus && (
        <aside className={peoplePop.mounted ? 'side people-open' : 'side'}>
          {trouble && <Trouble kind={trouble} />}
          {invitePop.mounted && <Invite code={code} media={media} fp={snap.host.fp} leaving={invitePop.leaving} />}
          <People
            party={party}
            members={snap.members}
            policy={snap.policy}
            isHost={snap.host.me}
            leaving={narrow && peoplePop.leaving}
            onRename={onRename}
          />
          {isBottom ? (
            <div className="side-split" ref={splitRef}>
              <Guard part>
                <Chat party={party} snap={snap} reactions={false} />
              </Guard>
              <Splitter
                orientation="vertical"
                value={bottomChat}
                min={MIN_BOTTOM_CHAT}
                max={MAX_BOTTOM_CHAT}
                onStart={() => {
                  dragStart.current = bottomChat
                }}
                onMove={(dx) => {
                  const w = splitRef.current?.clientWidth || 960
                  setBottomChat(dragStart.current + (dx / w) * 100)
                }}
                onStep={(step) => setBottomChat(bottomChat + step * 3)}
                onReset={resetBottomChat}
              />
              <Guard part>
                <Playlist party={party} snap={snap} />
              </Guard>
            </div>
          ) : (
            <Guard part>
              <Chat party={party} snap={snap} reactions={!!media} />
            </Guard>
          )}
        </aside>
      )}
    </main>
  )
}

function Status({ party, snap }: { party: Party; snap: Snapshot }) {
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 500)
    return () => clearInterval(id)
  }, [])
  const label = snap.held
    ? t.ads.pause
    : { connecting: t.connecting, alone: t.alone, offline: t.offline, blocked: t.netBlocked, live: t.inRoom(snap.members.length) }[
        snap.status
      ]
  return (
    <div className={`status status-${snap.held ? 'held' : snap.status}`} title={label}>
      <span className="status-dot" aria-hidden="true" />
      <span className="status-label swap" key={label}>
        {label}
      </span>
      {snap.state.media && snap.state.media.kind !== 'page' && (
        <span className="timecode" aria-label="Position">
          {timecode(party.expected())}
        </span>
      )}
    </div>
  )
}

function Ticket({ code }: { code: string }) {
  return (
    <div className="ticket">
      <span className="ticket-label" aria-hidden="true">
        {t.code}
      </span>
      <SecretCode code={code} />
    </div>
  )
}

async function copyText(text: string): Promise<boolean> {
  if (native) {
    native.copy(text)
    return true
  }
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function useCopy(text: string) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(id)
  }, [copied])
  return {
    copied,
    copy: async (fallback?: HTMLInputElement | null) => {
      if (await copyText(text)) setCopied(true)
      else fallback?.select()
    },
  }
}

function ShareButtons({ code, media, fp }: { code: string; media: Media | null; fp: string | null }) {
  const url = roomUrl(location.origin, code, media, fp)
  const { copied, copy } = useCopy(url)
  const canShare = !!native || typeof navigator.share === 'function'
  const share = () => {
    if (native) native.share('CueUp', t.shareText, url)
    else navigator.share({ title: 'CueUp', text: t.shareText, url }).catch(() => {})
  }
  return (
    <>
      <button
        type="button"
        className="btn btn-secondary btn-icon"
        aria-label={copied ? t.copied : t.copyLink}
        data-tip={copied ? t.copied : t.copyLink}
        data-tip-show={copied ? '' : undefined}
        onClick={() => copy()}
      >
        <span className="swap" key={String(copied)}>
          {copied ? <IconCheck /> : <IconCopy />}
        </span>
      </button>
      {canShare && (
        <button type="button" className="btn btn-ghost btn-icon" aria-label={t.share} data-tip={t.share} onClick={share}>
          <IconShare />
        </button>
      )}
    </>
  )
}

function Invite({ code, media, fp, leaving }: { code: string; media: Media | null; fp: string | null; leaving?: boolean }) {
  const url = roomUrl(location.origin, code, media, fp)
  const { copied, copy } = useCopy(url)
  const input = useRef<HTMLInputElement>(null)
  return (
    <section className="invite card" aria-labelledby="invite-title" data-leaving={leaving ? '' : undefined}>
      <h2 id="invite-title" className="invite-title">
        {t.inviteTitle}
      </h2>
      <p>{t.inviteBody}</p>
      <div className="field-row">
        <label htmlFor="invite-url" className="sr-only">
          {t.copyLink}
        </label>
        <input id="invite-url" className="input input-sm" readOnly value={url} ref={input} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn-primary btn-sm" onClick={() => copy(input.current)}>
          <span className="swap" key={String(copied)}>
            {copied ? t.copied : t.copyLink}
          </span>
        </button>
      </div>
    </section>
  )
}

/** Nobody can be reached, and what helps. */
function Trouble({ kind }: { kind: 'offline' | 'blocked' }) {
  return (
    <section className="trouble card" role="status">
      <h2 className="invite-title">{kind === 'offline' ? t.offlineTitle : t.netBlockedTitle}</h2>
      <p>{kind === 'offline' ? t.offlineBody : t.netBlockedBody}</p>
    </section>
  )
}

function ChangeVideo({ party, onDone, autoFocus, leaving }: { party: Party; onDone: () => void; autoFocus?: boolean; leaving?: boolean }) {
  const field = useLink()
  const { note } = field
  const lastNote = useRef(note)
  if (note) lastNote.current = note
  const shownNote = note ?? lastNote.current
  const notePop = usePresence(note !== null, 200)
  const pick = (f: File) => {
    if (party.shareFile(f)) onDone()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const p = field.check()
    if (!p) return
    party.setMedia(p.media, p.start)
    field.clear()
    onDone()
  }
  return (
    <form className="change" onSubmit={submit} noValidate data-leaving={leaving ? '' : undefined}>
      <label htmlFor="change-link" className="sr-only">
        {t.linkLabel}
      </label>
      <div className="field-row">
        <input
          id="change-link"
          className="input"
          type="url"
          inputMode="url"
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder={t.linkPlaceholder}
          value={field.link}
          aria-invalid={!!note?.error}
          aria-describedby="change-note"
          onChange={(e) => field.setLink(e.target.value)}
        />
        <button className="btn btn-primary" type="submit">
          {t.switchVideo}
        </button>
      </div>
      <div id="change-note" aria-live="polite">
        {notePop.mounted && shownNote && (
          <p className={shownNote.error ? 'note note-error' : 'note'} data-leaving={notePop.leaving ? '' : undefined}>
            {shownNote.text}
          </p>
        )}
      </div>
      <div className="file-row">
        <span className="join-or">{t.file.homeOr}</span>
        <FileButton className="btn btn-secondary" label={t.file.pick} onFile={pick}>
          {t.file.pick}
        </FileButton>
      </div>
    </form>
  )
}

function PageParty({ media, code, fp }: { media: Extract<Media, { kind: 'page' }>; code: string; fp: string | null }) {
  return (
    <div className="screen screen-empty">
      <div className="empty">
        <h1 className="display empty-title">{t.pageTitle(media.host)}</h1>
        <p>{t.pageBody}</p>
        <div className="empty-actions">
          <a className="btn btn-primary" href={pageJoinUrl(media.url, code, fp)} target="_blank" rel="noopener noreferrer">
            <IconExternal size={16} />
            {t.pageOpen(media.host)}
          </a>
          <a className="btn btn-secondary" href="/cueup-extension.zip" download>
            {t.pageGetExt}
          </a>
        </div>
        <p className="note">{t.pageChatHint}</p>
      </div>
    </div>
  )
}

function NameGate({ code, media, onDone }: { code: string; media: Media | null; onDone: (name: string, remember: boolean) => void }) {
  const [name, setName] = useState('')
  const [remember, setRemember] = useState(true)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = name.replace(/\s+/g, ' ').trim().slice(0, 24)
    if (n) onDone(n, remember)
  }
  return (
    <div className="page gate">
      <header className="topbar">
        <Logo />
        <div className="topbar-end">
          <DesignPicker />
        </div>
      </header>
      <main className="gate-main">
        <form className="gate-card card" onSubmit={submit}>
          <Ticket code={code} />
          {media && <p className="gate-media">{mediaLabel(media)}</p>}
          <h1 className="display gate-title">{t.gateTitle}</h1>
          <label htmlFor="name" className="label">
            {t.gateLabel}
          </label>
          <input
            id="name"
            className="input"
            autoComplete="nickname"
            autoFocus
            maxLength={24}
            placeholder={t.gatePlaceholder}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>{t.rememberName}</span>
          </label>
          <button className="btn btn-primary btn-block" type="submit" disabled={!name.trim()}>
            {t.join}
          </button>
          <p className="note">{t.gateHint}</p>
        </form>
      </main>
    </div>
  )
}

export function Message({ text }: { text: string }) {
  return (
    <div className="page gate">
      <header className="topbar">
        <Logo />
      </header>
      <main className="gate-main">
        <div className="gate-card card">
          <p className="gate-message">{text}</p>
          <a className="btn btn-primary" {...linkProps('/')}>
            {t.toHome}
          </a>
        </div>
      </main>
    </div>
  )
}
