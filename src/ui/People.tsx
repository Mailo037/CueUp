import { useState, type FormEvent } from 'react'
import { t } from '../copy'
import type { Member, PartyLike } from '../sync/party'
import { inkOn } from './ink'

/** Everyone in the room, side by side. Your own name can be changed below the list. */
export function People({ party, members, onRename }: { party: PartyLike; members: Member[]; onRename: (n: string) => void }) {
  const [editing, setEditing] = useState(false)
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
    <section className="people" aria-labelledby="people-title">
      <h2 id="people-title" className="side-title">
        {t.people} <span className="count">{members.length}</span>
      </h2>
      <ul className="people-list">
        {members.map((m) => (
          <li key={m.id} className="person">
            <span className="avatar" style={{ background: m.color, color: inkOn(m.color) }} aria-hidden="true">
              {m.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="person-name">{m.name}</span>
            {m.self && <span className="tag">({t.you})</span>}
          </li>
        ))}
      </ul>
      {editing ? (
        <form className="rename" onSubmit={save}>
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
      )}
    </section>
  )
}
