import { useEffect, useRef, useState, type FormEvent } from 'react'
import { t } from '../copy'
import { PERMS, type Member, type PartyLike, type Policy } from '../sync/party'
import { IconBan, IconCrown, IconMore, IconUserX } from './Icons'
import { inkOn } from './ink'
import { useExitList, usePresence } from './motion'

/**
 * Everyone in the room, side by side. Your own name can be changed below the list.
 * The host also gets a menu per person: take rights away, remove, ban.
 */
export function People({
  party,
  members,
  policy,
  isHost,
  leaving,
  onRename,
}: {
  party: PartyLike
  members: Member[]
  policy: Policy | null
  isHost: boolean
  leaving?: boolean
  onRename: (n: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const renamePop = usePresence(editing, 200)
  const rows = useExitList(members, 220)
  const self = members.find((m) => m.self)
  const [name, setName] = useState(self?.name ?? '')

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    party.setName(name)
    onRename(name.trim())
    setEditing(false)
  }

  return (
    <section className="people" aria-labelledby="people-title" data-leaving={leaving ? '' : undefined}>
      <h2 id="people-title" className="side-title">
        {t.people} <span className="count">{members.length}</span>
      </h2>
      <ul className="people-list">
        {rows.map(({ item: m, leaving: rowLeaving }) => (
          <li key={m.id} className="person" data-leaving={rowLeaving ? '' : undefined}>
            <span className="avatar" style={{ background: m.color, color: inkOn(m.color) }} aria-hidden="true">
              {m.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="person-name">{m.name}</span>
            {m.self && <span className="tag">({t.you})</span>}
            {m.host && (
              <span className="host-tag" title={t.host}>
                <IconCrown size={13} />
                {t.host}
              </span>
            )}
            {isHost && !m.self && m.deny.length > 0 && <span className="tag">{t.limited}</span>}
            {isHost && !m.self && !rowLeaving && <MemberMenu party={party} member={m} policy={policy} />}
          </li>
        ))}
      </ul>
      {renamePop.mounted ? (
        <form className="rename" onSubmit={save} data-leaving={renamePop.leaving ? '' : undefined}>
          <label htmlFor="rename" className="sr-only">
            {t.gateLabel}
          </label>
          <input id="rename" className="input input-sm" value={name} maxLength={24} autoFocus onChange={(e) => setName(e.target.value)} />
          <button className="btn btn-secondary btn-sm" type="submit">
            {t.save}
          </button>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setEditing(false)}>
            {t.cancel}
          </button>
        </form>
      ) : (
        <p className="people-foot">
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setName(self?.name ?? '')
              setEditing(true)
            }}
          >
            {t.rename}
          </button>
          {self?.dev && (
            <span className="my-id">
              {t.yourId} <code>{self.dev}</code>
            </span>
          )}
        </p>
      )}
    </section>
  )
}

/** Close a popup on outside click or Escape. */
export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onEvent = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', onEvent)
    document.addEventListener('keydown', onEvent)
    return () => {
      document.removeEventListener('pointerdown', onEvent)
      document.removeEventListener('keydown', onEvent)
    }
  }, [open, close])
  return ref
}

const MENU_W = 272

function MemberMenu({ party, member, policy }: { party: PartyLike; member: Member; policy: Policy | null }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const lastPos = useRef<{ top: number; left: number }>({ top: 0, left: 0 })
  if (pos) lastPos.current = pos
  const open = pos !== null
  const menu = usePresence(open, 200)
  const ref = useDismiss(open, () => setPos(null))
  const label = t.memberMenu(member.name)
  useEffect(() => {
    if (!open) return
    const close = () => setPos(null)
    addEventListener('resize', close)
    return () => removeEventListener('resize', close)
  }, [open])
  const coords = pos ?? lastPos.current
  return (
    <div className="member-menu-wrap" ref={ref}>
      <button
        type="button"
        className="btn btn-ghost btn-icon btn-sm member-menu-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          if (open) return setPos(null)
          // Fixed position, kept inside the window: the list can sit anywhere on the screen.
          const r = e.currentTarget.getBoundingClientRect()
          const left = Math.min(Math.max(8, r.right - MENU_W), innerWidth - MENU_W - 8)
          const below = r.bottom + 6
          setPos({ top: below + 360 > innerHeight ? Math.max(8, r.top - 6 - 360) : below, left })
        }}
      >
        <IconMore />
      </button>
      {menu.mounted && (
        <div
          className="pop member-menu"
          role="menu"
          aria-label={label}
          data-leaving={menu.leaving ? '' : undefined}
          style={{ top: coords.top, left: coords.left, width: MENU_W }}
        >
          <p className="pop-head">
            <b>{member.name}</b>
            {member.dev && (
              <span className="pop-id" title={t.idOf(member.name)}>
                {member.dev}
              </span>
            )}
          </p>
          {member.dev && (
            <fieldset className="pop-group">
              <legend className="pop-label">{t.memberRights}</legend>
              {PERMS.map((perm) => {
                const everyone = policy ? policy.allow[perm] : true
                return (
                  <label key={perm} className={everyone ? 'check' : 'check check-off'}>
                    <input
                      type="checkbox"
                      checked={everyone && !member.deny.includes(perm)}
                      disabled={!everyone}
                      onChange={(e) => party.setDeny(member.id, perm, !e.target.checked)}
                    />
                    <span>{t.perms[perm]}</span>
                  </label>
                )
              })}
            </fieldset>
          )}
          <div className="pop-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setPos(null)
                party.kick(member.id, false)
              }}
            >
              <IconUserX size={16} />
              {t.kick}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm btn-danger"
              onClick={() => {
                setPos(null)
                party.kick(member.id, true)
              }}
            >
              <IconBan size={16} />
              {t.ban}
            </button>
            <p className="pop-hint">{t.banHint}</p>
          </div>
        </div>
      )}
    </div>
  )
}
