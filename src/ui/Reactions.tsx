import { useEffect, useState } from 'react'
import { t } from '../copy'
import { REACTIONS, type Party, type Reaction } from '../sync/party'

type Floating = Reaction & { x: number }

/** Emoji that float up over the video. */
export function Reactions({ party }: { party: Party }) {
  const [items, setItems] = useState<Floating[]>([])
  useEffect(
    () =>
      party.onReaction((r) => {
        const item = { ...r, x: 8 + Math.random() * 80 }
        setItems((list) => [...list.slice(-14), item])
        setTimeout(() => setItems((list) => list.filter((i) => i.id !== item.id)), 2600)
      }),
    [party],
  )
  return (
    <div className="reactions" aria-hidden="true">
      {items.map((r) => (
        <span key={r.id} className="reaction" style={{ left: r.x + '%' }}>
          <span className="reaction-emoji">{r.emoji}</span>
          <span className="reaction-name" style={{ background: r.color }}>
            {r.name}
          </span>
        </span>
      ))}
    </div>
  )
}

export function ReactionBar({ party }: { party: Party }) {
  return (
    <div className="reaction-bar" role="group" aria-label={t.react}>
      {REACTIONS.map((e) => (
        <button key={e} type="button" className="reaction-btn" onClick={() => party.react(e)}>
          {e}
        </button>
      ))}
    </div>
  )
}
