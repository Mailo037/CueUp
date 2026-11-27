import { linkProps } from './router'

// The mark: a play triangle with a cue dot in the corner. Cue dots are the small circles
// that flash in the corner of a film reel to tell the projectionist "switch now".
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect className="mark-bg" x="1" y="1" width="30" height="30" rx="9" />
      <path className="mark-play" d="M12 9.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L13.5 8.64A1 1 0 0 0 12 9.5z" />
      <circle className="mark-cue" cx="24.5" cy="7.5" r="2.6" />
    </svg>
  )
}

export function Logo() {
  return (
    <a className="logo" {...linkProps('/')} aria-label="CueUp">
      <Mark />
      <span className="logo-word">CueUp</span>
    </a>
  )
}
