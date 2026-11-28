import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import { t } from '../copy'
import { parseMedia, sameMedia } from '../lib/media'
import { cachedTitle, fetchTitle, useVideoTitle } from '../lib/meta'
import { timecode } from '../lib/time'
import { MAX_PLAYLIST, type PartyLike, type PlaylistItem, type Snapshot } from '../sync/party'
import { IconChevronDown, IconChevronUp, IconFilm, IconPlay, IconPlaylist, IconPlus, IconSkipNext, IconTrash } from './Icons'
import { useExitList, usePresence } from './motion'

export function Playlist({ party, snap, leaving }: { party: PartyLike; snap: Snapshot; leaving?: boolean }) {
  const { playlist, state, can } = snap
  const [link, setLink] = useState('')
  const [error, setError] = useState<'bad' | 'full' | null>(null)
  const lastError = useRef<'bad' | 'full' | null>(null)
  if (error) lastError.current = error
  const errorPop = usePresence(error !== null, 200)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const rows = useExitList(playlist, 220)

  const activeId =
    state.queueId && playlist.some((x) => x.id === state.queueId)
      ? state.queueId
      : !state.queueId && state.media
        ? (playlist.find((x) => sameMedia(x.media, state.media))?.id ?? null)
        : null

  const activeIdx = activeId ? playlist.findIndex((x) => x.id === activeId) : -1
  const hasNext = playlist.length > 0 && (activeIdx === -1 ? true : activeIdx < playlist.length - 1)

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!can.media) return
    const p = parseMedia(link)
    if (!p) return setError('bad')
    if (playlist.length >= MAX_PLAYLIST) return setError('full')
    const title = cachedTitle(p.media) ?? undefined
    const added = party.addToPlaylist(p.media, p.start, title)
    if (!added) return
    if (!title && p.media.kind === 'youtube') void fetchTitle(p.media)
    setLink('')
    setError(null)
  }

  const onDropRow = (targetIdx: number) => {
    if (dragId && can.media) party.movePlaylistItem(dragId, targetIdx)
    setDragId(null)
    setOverId(null)
  }

  return (
    <section className="playlist" aria-label={t.playlist} data-leaving={leaving ? '' : undefined}>
      <div className="pl-head">
        <h2 className="side-title">
          {t.playlist} {playlist.length > 0 && <span className="count">{playlist.length}</span>}
        </h2>
        {hasNext && can.media && (
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-sm"
            aria-label={t.playlistNext}
            data-tip={t.playlistNext}
            onClick={() => party.playNext()}
          >
            <IconSkipNext size={16} />
          </button>
        )}
      </div>

      <div className="pl-wrap">
        <ol className="pl-list">
          {rows.length === 0 && (
            <li className="feed-empty">
              <IconPlaylist size={22} />
              <span>{t.playlistEmpty}</span>
            </li>
          )}
          {rows.map(({ item, leaving: rowLeaving }) => {
            const liveIdx = playlist.findIndex((x) => x.id === item.id)
            const idx = liveIdx >= 0 ? liveIdx : 0
            return (
              <PlaylistRow
                key={item.id}
                item={item}
                index={idx}
                total={playlist.length}
                active={!rowLeaving && item.id === activeId}
                leaving={rowLeaving}
                canEdit={can.media && !rowLeaving}
                dragging={dragId === item.id}
                dropTarget={overId === item.id && dragId !== item.id}
                onPlay={() => party.playFromPlaylist(item.id)}
                onRemove={() => party.removeFromPlaylist(item.id)}
                onMove={(to) => party.movePlaylistItem(item.id, to)}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', item.id)
                  setDragId(item.id)
                }}
                onDragOver={(e) => {
                  if (!dragId || dragId === item.id) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (overId !== item.id) setOverId(item.id)
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  if (liveIdx >= 0) onDropRow(liveIdx)
                }}
                onDragEnd={() => {
                  setDragId(null)
                  setOverId(null)
                }}
              />
            )
          })}
        </ol>
      </div>

      <form className="pl-form" onSubmit={add} noValidate>
        <label htmlFor="pl-input" className="sr-only">
          {t.playlistAdd}
        </label>
        <input
          id="pl-input"
          className="input"
          type="url"
          inputMode="url"
          autoComplete="off"
          disabled={!can.media}
          placeholder={can.media ? t.playlistPlaceholder : t.playlistOff}
          value={can.media ? link : ''}
          aria-invalid={error !== null}
          onChange={(e) => {
            setLink(e.target.value)
            if (error) setError(null)
          }}
        />
        <button
          className="btn btn-primary btn-icon"
          type="submit"
          aria-label={t.playlistAdd}
          data-tip={t.playlistAdd}
          data-tip-up
          disabled={!can.media || !link.trim()}
        >
          <IconPlus />
        </button>
      </form>
      {errorPop.mounted && (
        <p className="note note-error pl-note" data-leaving={errorPop.leaving ? '' : undefined}>
          {(error ?? lastError.current) === 'full' ? t.playlistFull : t.badLink}
        </p>
      )}
    </section>
  )
}

function PlaylistRow({
  item,
  index,
  total,
  active,
  leaving,
  canEdit,
  dragging,
  dropTarget,
  onPlay,
  onRemove,
  onMove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  item: PlaylistItem
  index: number
  total: number
  active: boolean
  leaving: boolean
  canEdit: boolean
  dragging: boolean
  dropTarget: boolean
  onPlay: () => void
  onRemove: () => void
  onMove: (to: number) => void
  onDragStart: (e: DragEvent<HTMLLIElement>) => void
  onDragOver: (e: DragEvent<HTMLLIElement>) => void
  onDrop: (e: DragEvent<HTMLLIElement>) => void
  onDragEnd: () => void
}) {
  const title = useVideoTitle(item.media, item.title)
  const [imgErr, setImgErr] = useState(false)
  const thumb = item.media.kind === 'youtube' && !imgErr ? `https://i.ytimg.com/vi/${item.media.id}/mqdefault.jpg` : null

  const cls =
    'pl-item' +
    (active ? ' pl-item-active' : '') +
    (dragging ? ' pl-item-drag' : '') +
    (dropTarget ? ' pl-item-over' : '')

  return (
    <li
      className={cls}
      data-leaving={leaving ? '' : undefined}
      draggable={canEdit && total > 1}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        className="pl-main"
        disabled={!canEdit}
        aria-label={`${t.playlistPlay}: ${title}`}
        onClick={onPlay}
      >
        <span className="pl-thumb" aria-hidden="true">
          {thumb ? <img src={thumb} alt="" loading="lazy" onError={() => setImgErr(true)} /> : <IconFilm size={16} />}
          <span className="pl-thumb-badge">
            <IconPlay size={12} />
          </span>
        </span>
        <span className="pl-info">
          <span className="pl-title">{title}</span>
          <span className="pl-meta">
            {active ? (
              <span className="pl-now">
                <span className="pl-now-dot" aria-hidden="true" />
                {t.playlistPlaying}
              </span>
            ) : (
              <span className="pl-idx">#{index + 1}</span>
            )}
            <span>{t.playlistAddedBy(item.addedName)}</span>
            {item.start > 0 && <span className="pl-time">{timecode(item.start)}</span>}
          </span>
        </span>
      </button>
      {canEdit && (
        <div className="pl-actions">
          {total > 1 && (
            <div className="pl-order">
              <button
                type="button"
                className="btn btn-ghost btn-icon pl-act-btn"
                aria-label={t.playlistMoveUp}
                data-tip={t.playlistMoveUp}
                data-tip-up={index === total - 1 ? '' : undefined}
                disabled={index === 0}
                onClick={() => onMove(index - 1)}
              >
                <IconChevronUp size={15} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon pl-act-btn"
                aria-label={t.playlistMoveDown}
                data-tip={t.playlistMoveDown}
                data-tip-up={index === total - 1 ? '' : undefined}
                disabled={index === total - 1}
                onClick={() => onMove(index + 1)}
              >
                <IconChevronDown size={15} />
              </button>
            </div>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-icon pl-act-btn pl-del-btn"
            aria-label={t.playlistRemove}
            data-tip={t.playlistRemove}
            data-tip-up={index === total - 1 && total > 1 ? '' : undefined}
            onClick={onRemove}
          >
            <IconTrash size={15} />
          </button>
        </div>
      )}
    </li>
  )
}
