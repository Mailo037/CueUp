import { useEffect, useRef, useState, type FormEvent } from 'react'
import { t } from '../copy'
import { normalizeCode } from '../lib/code'
import { hostFromQuery, mediaFromQuery, pageJoinUrl, roomPath, roomUrl } from '../lib/links'
import { mediaLabel, parseMedia, type Media } from '../lib/media'
import { native } from '../lib/native'
import { KEYS, load, loadName, save, saveName, updateName } from '../lib/storage'
import { timecode } from '../lib/time'
import { COLORS, type Party, type Snapshot } from '../sync/party'
import { Chat } from './Chat'
import { DesignPicker } from './DesignPicker'
import { FileButton, takePendingFile } from './FilePick'
import { DeniedToast, HostSettings, SecretCode } from './Host'
import { IconCheck, IconCopy, IconExternal, IconLeave, IconShare, IconSwap } from './Icons'
import { inkOn } from './ink'
import { Logo } from './Logo'
import { People } from './People'
import { Player } from './Player'
import { ReactionBar } from './Reactions'
import { linkProps, navigate } from './router'
import { useParty, useSnapshot, type Me } from './useParty'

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

  if (!code) return <Message text={t.badRoom} />
  if (!me)
    return (
      <NameGate
        code={code}
        media={initial?.media ?? null}
        onDone={(name, remember) => {
          saveName(name, remember)
          setMe({ name, color: myColor() })
        }}
      />
    )
  if (failed) return <Message text={t.connectFailed} />
  if (snap?.removed) return <Message text={snap.removed === 'banned' ? t.banned : t.kicked} />

  return (
    <div className="page room">
      <header className="topbar">
        <Logo />
        <Ticket code={code} />
        <div className="topbar-end">
          {snap && <ShareButtons code={code} media={snap.state.media} fp={snap.host.fp} />}
          {party && snap?.host.me && <HostSettings party={party} snap={snap} />}
          <DesignPicker />
          <button type="button" className="btn btn-ghost btn-icon" aria-label={t.leave} data-tip={t.leave} onClick={() => navigate('/')}>
            <IconLeave />
          </button>
        </div>
      </header>
      {party && snap ? (
        <RoomBody party={party} snap={snap} code={code} onRename={updateName} />
      ) : (
        <main className="room-main">
          <p className="loading">{t.connecting}</p>
        </main>
      )}
    </div>
  )
}

function RoomBody({ party, snap, code, onRename }: { party: Party; snap: Snapshot; code: string; onRename: (n: string) => void }) {
  const media = snap.state.media
  const [changing, setChanging] = useState(false)
  const [peopleOpen, setPeopleOpen] = useState(false)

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

  const others = snap.members.length - 1
  const owner = media?.kind === 'local' ? snap.members.find((m) => m.dev === media.dev) : undefined

  return (
    <main className="room-main">
      <section className="stage">
        {!media ? (
          <div className="screen screen-empty">
            <div className="empty">
              <h1 className="display empty-title">{t.noVideoTitle}</h1>
              <p>{t.noVideoBody}</p>
              {snap.can.media ? <ChangeVideo party={party} onDone={() => {}} autoFocus /> : <p className="note">{t.denied.media}</p>}
            </div>
          </div>
        ) : media.kind === 'page' ? (
          <PageParty media={media} code={code} />
        ) : (
          <Player party={party} media={media} source={snap.source} owner={owner?.name} />
        )}

        <div className="stage-bar">
          <div className="stage-info">
            <Status party={party} snap={snap} />
            {media && (
              <p className="now-playing">
                {mediaLabel(media)}
                {media.kind === 'local' && (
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
            onClick={() => setPeopleOpen((o) => !o)}
          >
            {snap.members.slice(0, 3).map((m) => (
              <span key={m.id} className="avatar avatar-xs" style={{ background: m.color, color: inkOn(m.color) }} aria-hidden="true">
                {m.name.slice(0, 1).toUpperCase()}
              </span>
            ))}
            {snap.members.length > 3 && <span className="faces-more">+{snap.members.length - 3}</span>}
          </button>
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
        </div>
        {changing && media && snap.can.media && <ChangeVideo party={party} onDone={() => setChanging(false)} autoFocus />}
        <DeniedToast denied={snap.denied} />
      </section>

      <aside className={peopleOpen ? 'side people-open' : 'side'}>
        {others === 0 && snap.status !== 'connecting' && <Invite code={code} media={media} fp={snap.host.fp} />}
        <People party={party} members={snap.members} policy={snap.policy} isHost={snap.host.me} onRename={onRename} />
        <Chat party={party} snap={snap} reactions={!!media} />
      </aside>
    </main>
  )
}

function Status({ party, snap }: { party: Party; snap: Snapshot }) {
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 500)
    return () => clearInterval(id)
  }, [])
  const label = snap.status === 'connecting' ? t.connecting : snap.status === 'alone' ? t.alone : t.inRoom(snap.members.length)
  return (
    <div className={`status status-${snap.status}`}>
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

function Invite({ code, media, fp }: { code: string; media: Media | null; fp: string | null }) {
  const url = roomUrl(location.origin, code, media, fp)
  const { copied, copy } = useCopy(url)
  const input = useRef<HTMLInputElement>(null)
  return (
    <section className="invite card" aria-labelledby="invite-title">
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

function ChangeVideo({ party, onDone, autoFocus }: { party: Party; onDone: () => void; autoFocus?: boolean }) {
  const [link, setLink] = useState('')
  const [bad, setBad] = useState(false)
  const pick = (f: File) => {
    if (party.shareFile(f)) onDone()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const p = parseMedia(link)
    if (!p) return setBad(true)
    party.setMedia(p.media, p.start)
    setLink('')
    onDone()
  }
  return (
    <form className="change" onSubmit={submit} noValidate>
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
          value={link}
          aria-invalid={bad}
          onChange={(e) => {
            setLink(e.target.value)
            setBad(false)
          }}
        />
        <button className="btn btn-primary" type="submit">
          {t.switchVideo}
        </button>
      </div>
      {bad && <p className="note note-error">{t.badLink}</p>}
      <div className="file-row">
        <span className="join-or">{t.file.homeOr}</span>
        <FileButton className="btn btn-secondary" label={t.file.pick} onFile={pick}>
          {t.file.pick}
        </FileButton>
      </div>
    </form>
  )
}

function PageParty({ media, code }: { media: Extract<Media, { kind: 'page' }>; code: string }) {
  return (
    <div className="screen screen-empty">
      <div className="empty">
        <h1 className="display empty-title">{t.pageTitle(media.host)}</h1>
        <p>{t.pageBody}</p>
        <div className="empty-actions">
          <a className="btn btn-primary" href={pageJoinUrl(media.url, code)} target="_blank" rel="noopener noreferrer">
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
