import { useSyncExternalStore } from 'react'
import { KEYS, load, remove, save } from '../lib/storage'
import { withViewTransition } from './motion'

export const LAYOUTS = ['right', 'left', 'bottom', 'focus'] as const
export type Layout = (typeof LAYOUTS)[number]
type PanelLayout = Exclude<Layout, 'focus'>

export const DEFAULT_SIDE_W = 340
export const MIN_SIDE_W = 260
export const MAX_SIDE_W = 680

export const DEFAULT_STAGE_H = 54
export const MIN_STAGE_H = 26
export const MAX_STAGE_H = 76

export const DEFAULT_BOTTOM_CHAT = 58
export const MIN_BOTTOM_CHAT = 32
export const MAX_BOTTOM_CHAT = 74

export interface LayoutState {
  layout: Layout
  lastPanel: PanelLayout
  sideWidth: number
  stageHeight: number
  bottomChat: number
}

const subs = new Set<() => void>()

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(v)))

function readNum(key: string, fallback: number, min: number, max: number): number {
  const raw = load(key)
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) ? clamp(n, min, max) : fallback
}

function readLayout(): Layout {
  const saved = load(KEYS.layout)
  return saved && (LAYOUTS as readonly string[]).includes(saved) ? (saved as Layout) : 'right'
}

const initLayout = readLayout()
let state: LayoutState = {
  layout: initLayout,
  lastPanel: initLayout === 'focus' ? 'right' : initLayout,
  sideWidth: readNum(KEYS.sideWidth, DEFAULT_SIDE_W, MIN_SIDE_W, MAX_SIDE_W),
  stageHeight: readNum(KEYS.stageHeight, DEFAULT_STAGE_H, MIN_STAGE_H, MAX_STAGE_H),
  bottomChat: readNum(KEYS.bottomChat, DEFAULT_BOTTOM_CHAT, MIN_BOTTOM_CHAT, MAX_BOTTOM_CHAT),
}

function emit(next: LayoutState) {
  state = next
  for (const cb of subs) cb()
}

export function setLayout(layout: Layout) {
  if (layout === state.layout) return
  save(KEYS.layout, layout)
  withViewTransition(() =>
    emit({
      ...state,
      layout,
      lastPanel: layout === 'focus' ? state.lastPanel : layout,
    }),
  )
}

export function exitFocus() {
  setLayout(state.lastPanel)
}

export function setSideWidth(px: number) {
  const sideWidth = clamp(px, MIN_SIDE_W, MAX_SIDE_W)
  if (sideWidth === state.sideWidth) return
  save(KEYS.sideWidth, String(sideWidth))
  emit({ ...state, sideWidth })
}

export function setStageHeight(pct: number) {
  const stageHeight = clamp(pct, MIN_STAGE_H, MAX_STAGE_H)
  if (stageHeight === state.stageHeight) return
  save(KEYS.stageHeight, String(stageHeight))
  emit({ ...state, stageHeight })
}

export function setBottomChat(pct: number) {
  const bottomChat = clamp(pct, MIN_BOTTOM_CHAT, MAX_BOTTOM_CHAT)
  if (bottomChat === state.bottomChat) return
  save(KEYS.bottomChat, String(bottomChat))
  emit({ ...state, bottomChat })
}

export function resetSideWidth() {
  remove(KEYS.sideWidth)
  emit({ ...state, sideWidth: DEFAULT_SIDE_W })
}

export function resetStageHeight() {
  remove(KEYS.stageHeight)
  emit({ ...state, stageHeight: DEFAULT_STAGE_H })
}

export function resetBottomChat() {
  remove(KEYS.bottomChat)
  emit({ ...state, bottomChat: DEFAULT_BOTTOM_CHAT })
}

export function resetLayoutSizes() {
  remove(KEYS.sideWidth)
  remove(KEYS.stageHeight)
  remove(KEYS.bottomChat)
  emit({
    ...state,
    sideWidth: DEFAULT_SIDE_W,
    stageHeight: DEFAULT_STAGE_H,
    bottomChat: DEFAULT_BOTTOM_CHAT,
  })
}

export function isCustomSized(s: LayoutState): boolean {
  if (s.layout === 'bottom') return s.stageHeight !== DEFAULT_STAGE_H || s.bottomChat !== DEFAULT_BOTTOM_CHAT
  if (s.layout === 'right' || s.layout === 'left') return s.sideWidth !== DEFAULT_SIDE_W
  return false
}

export function useLayout(): LayoutState {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => {
        subs.delete(cb)
      }
    },
    () => state,
  )
}
