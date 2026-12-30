// Who gets "don't wait". Somebody always has to be able to press it.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Party } from '../src/sync/party'
import { newKeyPair } from '../src/sync/sign'
import { AdBanner } from '../src/ui/Ads'
import { Stage, settle, yt } from './net'

let s: Stage
beforeEach(() => {
  s = new Stage()
})
afterEach(() => s.end())

const shows = (party: Party) => {
  const html = renderToStaticMarkup(createElement(AdBanner, { party, snap: party.getSnapshot() }))
  return html ? (html.includes('<button') ? 'button' : 'text') : 'nothing'
}
const start = async (control: boolean) => {
  const k = await newKeyPair()
  const host = s.add('host', { media: yt, started: true, host: { pub: k.pub, priv: k.priv } })
  await settle()
  const guest = s.add('guest')
  await settle()
  host.setAllow('control', control)
  host.play(0)
  await settle()
  return { host, guest }
}

it('the others decide while one person has an ad', async () => {
  const { host, guest } = await start(true)
  host.setAd(true)
  await settle()
  expect([shows(host), shows(guest)]).toEqual(['nothing', 'button'])
  guest.setAd(true)
  await settle()
  expect([shows(host), shows(guest)]).toEqual(['button', 'button'])
})

it('the one with the ad decides if nobody else may', async () => {
  const { host, guest } = await start(false)
  host.setAd(true)
  await settle()
  expect([shows(host), shows(guest)]).toEqual(['button', 'text'])
  guest.setAd(true)
  await settle()
  expect([shows(host), shows(guest)]).toEqual(['button', 'nothing'])
})
