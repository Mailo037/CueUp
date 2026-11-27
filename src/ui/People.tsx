import { useState, type FormEvent } from 'react'
import { t } from '../copy'
import type { Member, Party } from '../sync/party'

export function People({ party, members, onRename }: { party: Party; members: Member[]; onRename: (n: string) => void }) {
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
            <span className="avatar" style={{ background: m.color }} aria-hidden="true">
              {m.name.slice(0, 1).toUpperCase()}
            </span>
            {m.self && editing ? (
              <form className="rename" onSubmit={save}>
                <label htmlFor="rename" className="sr-only">
                  {t.gateLabel}
                </label>
                <input id="rename" className="input input-sm" value={name} maxLength={24} autoFocus onChange={(e) => setName(e.target.value)} />
                <button className="btn btn-secondary btn-sm" type="submit">
                  {t.save}
                </button>
              </form>
            ) : (
              <>
                <span className="person-name">{m.name}</span>
                {m.self && (
                  <>
                    <span className="tag">{t.you}</span>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        setName(m.name)
                        setEditing(true)
                      }}
                    >
                      {t.rename}
                    </button>
                  </>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
