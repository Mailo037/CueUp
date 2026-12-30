import { useRef, type ReactNode } from 'react'
import { canPickFile } from '../lib/native'
import { IconFile } from './Icons'

/** What the file picker offers. Anything the browser can play works; these are the usual ones. */
const ACCEPT = 'video/*,audio/*,.mkv,.mov,.m4v,.webm,.flac,.opus'

/** A button that opens the file picker. The file never leaves the computer through it. */
export function FileButton({
  onFile,
  className = 'btn btn-secondary',
  label,
  tip,
  children,
}: {
  onFile: (f: File) => void
  className?: string
  label: string
  tip?: string
  children?: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  if (!canPickFile) return null
  return (
    <>
      <button type="button" className={className} aria-label={label} data-tip={tip} onClick={() => input.current?.click()}>
        <IconFile size={children ? 16 : undefined} />
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) onFile(f)
        }}
      />
    </>
  )
}

// A file picked on the start page, handed to the party once it is up.
let pending: File | null = null
export const setPendingFile = (f: File) => {
  pending = f
}
export const takePendingFile = (): File | null => {
  const f = pending
  pending = null
  return f
}
