const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const DARK = '#0d1117'
const DARK_L = lum(DARK)

/** Dark or white text, whichever is easier to read on this colour (used for avatar letters). */
export function inkOn(hex: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return '#ffffff'
  const l = lum(hex)
  return (l + 0.05) / (DARK_L + 0.05) > 1.05 / (l + 0.05) ? DARK : '#ffffff'
}
