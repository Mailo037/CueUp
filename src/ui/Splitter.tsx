import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { t } from '../copy'

interface SplitterProps {
  orientation: 'vertical' | 'horizontal'
  value: number
  min: number
  max: number
  onStart: () => void
  onMove: (deltaPx: number) => void
  onStep: (delta: number) => void
  onReset: () => void
  className?: string
}

/**
 * Accessible drag handle between two panels.
 * Uses pointer capture and temporarily sets `data-resizing` on `<html>` so iframes
 * (like the YouTube player) never swallow drag events while crossing over them.
 */
export function Splitter({ orientation, value, min, max, onStart, onMove, onStep, onReset, className }: SplitterProps) {
  const [active, setActive] = useState(false)
  const drag = useRef<{ start: number; pointerId: number } | null>(null)

  const finish = () => {
    if (!drag.current) return
    drag.current = null
    setActive(false)
    delete document.documentElement.dataset.resizing
  }

  useEffect(() => () => finish(), [])

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { start: orientation === 'vertical' ? e.clientX : e.clientY, pointerId: e.pointerId }
    setActive(true)
    document.documentElement.dataset.resizing = orientation
    onStart()
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const pos = orientation === 'vertical' ? e.clientX : e.clientY
    onMove(pos - d.start)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 3 : 1
    if (orientation === 'vertical') {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        onStep(-step)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        onStep(step)
      }
    } else {
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        onStep(-step)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        onStep(step)
      }
    }
    if (e.key === 'Enter' || e.key === '0') {
      e.preventDefault()
      onReset()
    }
  }

  const cls = `splitter splitter-${orientation === 'vertical' ? 'v' : 'h'}${className ? ' ' + className : ''}`
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={t.resizePanel}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      title={t.resizePanel}
      data-active={active ? '' : undefined}
      className={cls}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    >
      <span className="splitter-grip" aria-hidden="true" />
    </div>
  )
}
