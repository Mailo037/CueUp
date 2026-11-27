import { useEffect, useState } from 'react'
import { t } from '../copy'
import { PERMS, type PartyLike, type Snapshot } from '../sync/party'
import { IconEye, IconSliders } from './Icons'
import { useDismiss } from './People'

/** Host only: what everyone else may do. */
export function HostSettings({ party, snap }: { party: PartyLike; snap: Snapshot }) {
  const [open, setOpen] = useState(false)
  const ref = useDismiss(open, () => setOpen(false))
  const p = snap.policy
  const banned = p?.banned.length ?? 0
  return (
    <div className="picker" ref={ref}>
      <button
        type="button"
        className="btn btn-ghost btn-icon"
        aria-label={t.rules}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-tip={open ? undefined : t.rules}
        onClick={() => setOpen((o) => !o)}
      >
        <IconSliders />
      </button>
      {open && (
        <div className="pop rules-menu" role="dialog" aria-label={t.rules}>
          <fieldset className="pop-group">
            <legend className="pop-title">{t.rulesTitle}</legend>
            {PERMS.map((perm) => (
              <label key={perm} className="check">
                <input type="checkbox" checked={p ? p.allow[perm] : true} onChange={(e) => party.setAllow(perm, e.target.checked)} />
                <span>{t.perms[perm]}</span>
              </label>
            ))}
          </fieldset>
          {banned > 0 && (
            <div className="pop-row">
              <span>{t.bannedCount(banned)}</span>
              <button type="button" className="link-btn" onClick={() => party.unbanAll()}>
                {t.unbanAll}
              </button>
            </div>
          )}
          <p className="pop-hint">{t.rulesHint}</p>
        </div>
      )}
    </div>
  )
}

/** The party code, blurred until you click it. Handy when your screen is on stream. */
export function SecretCode({ code, className = 'ticket-code' }: { code: string; className?: string }) {
  const [shown, setShown] = useState(false)
  return (
    <button
      type="button"
      className={`${className} code-reveal`}
      data-shown={shown || undefined}
      aria-label={shown ? `${t.code} ${code}. ${t.hideCode}` : t.showCode}
      title={shown ? t.hideCode : t.showCode}
      onClick={() => setShown((s) => !s)}
    >
      <span className="code-text" aria-hidden={!shown}>
        {code}
      </span>
      {!shown && (
        <span className="code-eye" aria-hidden="true">
          <IconEye size={15} />
        </span>
      )}
    </button>
  )
}

/** A short note when something you tried isn't allowed by the host. */
export function DeniedToast({ denied }: { denied: Snapshot['denied'] }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!denied || Date.now() - denied.at > 3000) return
    setVisible(true)
    const id = setTimeout(() => setVisible(false), 3200)
    return () => clearTimeout(id)
  }, [denied])
  if (!visible || !denied) return null
  return (
    <p className="toast" role="status" key={denied.at}>
      {t.denied[denied.perm]}
    </p>
  )
}
