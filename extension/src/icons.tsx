// Icons only the extension needs. Same 24px grid as src/ui/Icons.tsx.
type P = { size?: number }
const base = (size = 18) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
})

/** A window with a sidebar on the right. */
export const IconPanel = ({ size }: P) => (
  <svg {...base(size)}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M15 4v16" />
  </svg>
)
/** A small window floating in the corner of a bigger one. */
export const IconFloat = ({ size }: P) => (
  <svg {...base(size)}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <rect x="12" y="12" width="6" height="5" rx="1" />
  </svg>
)
export const IconMinimize = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M6 12h12" />
  </svg>
)
