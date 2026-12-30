// What people other than the host may do in a party. Only the host can change this, and every
// change is signed with the host's key, so the other devices can check it came from the host.

import { count } from './clean'

export type Perm = 'chat' | 'control' | 'seek' | 'media' | 'react'
export const PERMS: readonly Perm[] = ['chat', 'control', 'seek', 'media', 'react']

export interface Policy {
  /** Grows with every change. The highest one wins. */
  v: number
  /** The host's current peer id. */
  host: string
  /** All of the host's peer ids, when they have the party open more than once. */
  hosts: string[]
  /** What everyone may do. */
  allow: Record<Perm, boolean>
  /** Rights taken away from single people, by device id. */
  deny: Record<string, Perm[]>
  /** Banned device ids. Banned internet addresses are not in here: only the host checks them. */
  banned: string[]
  /** Peer ids of banned people. They may still be connected, under another name and device id. */
  out: string[]
}

export const OPEN: Pick<Policy, 'allow' | 'deny' | 'banned' | 'out'> = {
  allow: { chat: true, control: true, seek: true, media: true, react: true },
  deny: {},
  banned: [],
  out: [],
}

const isPerm = (v: unknown): v is Perm => typeof v === 'string' && (PERMS as readonly string[]).includes(v)
export const ids = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 64).slice(-max) : []

/** Check and tidy a policy that came over the network. */
export function cleanPolicy(raw: unknown): Policy | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (count(r.v) === null || typeof r.host !== 'string') return null
  const a = (r.allow ?? {}) as Record<string, unknown>
  const allow = { ...OPEN.allow }
  for (const p of PERMS) if (typeof a[p] === 'boolean') allow[p] = a[p] as boolean
  const deny: Record<string, Perm[]> = {}
  if (r.deny && typeof r.deny === 'object') {
    for (const [dev, list] of Object.entries(r.deny as Record<string, unknown>).slice(0, 200)) {
      if (dev.length > 64 || !Array.isArray(list)) continue
      const perms = [...new Set(list.filter(isPerm))]
      if (perms.length) deny[dev] = perms
    }
  }
  const host = r.host.slice(0, 64)
  // CueUp 1.4 and older name only one.
  const hosts = [...new Set([host, ...ids(r.hosts, 10)])]
  return { v: r.v as number, host, hosts, allow, deny, banned: ids(r.banned, 200), out: ids(r.out, 100) }
}

/** The text the host signs for a policy. The room is part of it, so a policy can't be reused elsewhere. */
export const policyData = (room: string, json: string) => `${room}|pol|${json}`
export const kickData = (room: string, peer: string, ban: boolean, ts: number) => `${room}|kick|${peer}|${ban ? 1 : 0}|${ts}`
