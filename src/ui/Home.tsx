import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { t } from '../copy'
import { timecode } from '../lib/time'
import { joinFromText, newRoomPath, roomPath } from '../lib/links'
import { isChannelLink, parseMedia } from '../lib/media'
import { DesignPicker } from './DesignPicker'
import { FileButton, setPendingFile } from './FilePick'
import { IconCheckCircle, IconPhone, IconPuzzle } from './Icons'
import { Logo } from './Logo'
import { usePresence } from './motion'
import { navigate } from './router'
import { appUpdate, canPickFile, inApp } from '../lib/native'
import { promptInstall, useInstallable } from './install'

export function Home() {
  const [link, setLink] = useState('')
  const [linkError, setLinkError] = useState(false)
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState(false)
  const installable = useInstallable()

  const parsed = link.trim() ? parseMedia(link) : null
  const channel = !!parsed && isChannelLink(parsed.media)
  const pageHost = parsed?.media.kind === 'page' ? parsed.media.host : null
  const linkNote: ReactNode = channel ? (
    t.noVideoLink
  ) : linkError ? (
    t.badLink
  ) : pageHost ? (
    t.pageLinkNote(pageHost)
  ) : parsed ? (
    <span className="link-note">
      <IconCheckCircle size={16} />
      {t.recognized[parsed.media.kind]}
    </span>
  ) : null
  const lastLinkNote = useRef<ReactNode>(null)
  const lastLinkErr = useRef(false)
  if (linkNote) {
    lastLinkNote.current = linkNote
    lastLinkErr.current = linkError
  }
  const linkNotePop = usePresence(linkNote !== null, 200)
  const codeErrPop = usePresence(codeError, 200)

  const start = (e: FormEvent) => {
    e.preventDefault()
    if (!parsed || channel) return setLinkError(true)
    navigate(newRoomPath(parsed))
  }

  const join = (e: FormEvent) => {
    e.preventDefault()
    const to = joinFromText(code)
    if (!to) return setCodeError(true)
    navigate(roomPath(to.code, null, 0, to.fp))
  }

  return (
    <div className="page home">
      <header className="topbar">
        <Logo />
        <div className="topbar-end">
          <DesignPicker />
        </div>
      </header>

      <main>
        {appUpdate && (
          <aside className="app-update card">
            <p>{t.appUpdate(appUpdate)}</p>
            <a className="btn btn-secondary" href="/cueup.apk">
              {t.appUpdateGet}
            </a>
          </aside>
        )}
        <section className="hero">
          <div className="hero-copy">
            <h1 className="display hero-title">
              <span className="hl">
                {t.homeTitle.split(' ').map((w, i) => (
                  <span key={i}>
                    <span className="w" style={{ '--i': i } as CSSProperties}>
                      {w}
                    </span>{' '}
                  </span>
                ))}
              </span>
            </h1>
            <p className="lead">{t.homeLead}</p>

            <form className="start card" onSubmit={start} noValidate>
              <label htmlFor="link" className="label">
                {t.linkLabel}
              </label>
              <div className="field-row">
                <input
                  id="link"
                  className="input"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  placeholder={t.linkPlaceholder}
                  value={link}
                  aria-invalid={linkError}
                  aria-describedby="link-note"
                  onChange={(e) => {
                    setLink(e.target.value)
                    setLinkError(false)
                  }}
                />
                <button className="btn btn-primary" type="submit">
                  {t.start}
                </button>
              </div>
              <p
                id="link-note"
                className={linkError || (linkNotePop.leaving && lastLinkErr.current) ? 'note note-error' : 'note'}
                aria-live="polite"
              >
                {linkNotePop.mounted && (
                  <span className="note-text" data-leaving={linkNotePop.leaving ? '' : undefined}>
                    {linkNote ?? lastLinkNote.current}
                  </span>
                )}
              </p>
              {canPickFile && (
                <>
                  <div className="file-row">
                    <span className="join-or">{t.file.homeOr}</span>
                    <FileButton
                      className="btn btn-secondary"
                      label={t.file.pick}
                      onFile={(f) => {
                        setPendingFile(f)
                        navigate(newRoomPath(null))
                      }}
                    >
                      {t.file.pick}
                    </FileButton>
                  </div>
                  <p className="note">{t.file.homeNote}</p>
                </>
              )}
            </form>

            <form className="join" onSubmit={join} noValidate>
              <span className="join-or">{t.or}</span>
              <label htmlFor="code" className="sr-only">
                {t.codeLabel}
              </label>
              <input
                id="code"
                className="input input-code"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={2048}
                placeholder={t.codePlaceholder}
                value={code}
                aria-invalid={codeError}
                aria-describedby="code-note"
                onChange={(e) => {
                  setCode(e.target.value)
                  setCodeError(false)
                }}
              />
              <button className="btn btn-secondary" type="submit">
                {t.join}
              </button>
              <p id="code-note" className="note note-error join-note" aria-live="polite">
                {codeErrPop.mounted && (
                  <span className="note-text" data-leaving={codeErrPop.leaving ? '' : undefined}>
                    {t.badCode}
                  </span>
                )}
              </p>
            </form>
          </div>

          <Preview />
        </section>

        <section className="steps" aria-labelledby="steps-title">
          <h2 id="steps-title" className="section-title">
            {t.stepsTitle}
          </h2>
          <ol className="steps-list">
            {t.steps.map(([title, body], i) => (
              <li key={title} className="step">
                <span className="step-num" aria-hidden="true">
                  {i + 1}
                </span>
                <h3 className="step-title">{title}</h3>
                <p className="step-body">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        {!inApp && (
          <section className="extras">
            <article className="extra card">
              <span className="extra-icon" aria-hidden="true">
                <IconPuzzle size={22} />
              </span>
              <h2 className="extra-title">{t.extTitle}</h2>
              <p>{t.extBody}</p>
              <div className="extra-actions">
                <a className="btn btn-secondary" href="/cueup-extension.zip" download>
                  {t.extDownload}
                </a>
              </div>
              <details className="how">
                <summary>{t.extHow}</summary>
                <ol>
                  {t.extSteps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </details>
            </article>
            <article className="extra card">
              <span className="extra-icon" aria-hidden="true">
                <IconPhone size={22} />
              </span>
              <h2 className="extra-title">{t.appTitle}</h2>
              <p>{t.appBody}</p>
              <div className="extra-actions">
                <a className="btn btn-secondary" href="/cueup.apk" download>
                  {t.appApk}
                </a>
                {installable && (
                  <button className="btn btn-ghost" type="button" onClick={promptInstall}>
                    {t.appInstall}
                  </button>
                )}
              </div>
              <details className="how">
                <summary>{t.appHow}</summary>
                <ol>
                  {t.appSteps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </details>
            </article>
          </section>
        )}
      </main>

      <footer className="footer">
        <p>{t.footer}</p>
        <a href="/THIRD_PARTY_LICENSES.txt">{t.licences}</a>
      </footer>
    </div>
  )
}

/** The idea in one picture: one timeline, everyone on the same spot, moving together. */
function Preview() {
  const people = [
    { n: 'L', c: '#F2A93B' },
    { n: 'T', c: '#3E9BF0' },
    { n: 'M', c: '#30A46C' },
  ]
  const start = 12 * 60 + 4
  const [sec, setSec] = useState(start)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = setInterval(() => setSec((s) => (s - start >= 59 ? start : s + 1)), 1000)
    return () => clearInterval(id)
  }, [start])
  const progress = 38 + ((sec - start) / 60) * 8
  return (
    <figure className="preview" aria-hidden="true" style={{ '--p': progress + '%' } as CSSProperties}>
      <div className="preview-screen">
        <div className="preview-scene">
          <span className="preview-sun" />
          <span className="preview-hill preview-hill-1" />
          <span className="preview-hill preview-hill-2" />
        </div>
        <div className="preview-bar">
          <span className="preview-fill" />
          <span className="preview-head">
            <span className="preview-faces">
              {people.map((p) => (
                <span key={p.n} className="face" style={{ background: p.c }}>
                  {p.n}
                </span>
              ))}
            </span>
          </span>
        </div>
      </div>
      <figcaption className="preview-caption">
        <span className="dot-live" />
        <span className="tabular">{t.previewAll(timecode(sec))}</span>
      </figcaption>
    </figure>
  )
}
