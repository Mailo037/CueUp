// The words that give an ad away, in what players really write.
import { describe, expect, it } from 'vitest'
import { readClass, readData, readText } from '../extension/src/adsigns'

describe('Texts on the player', () => {
  it.each([
    'Werbung überspringen',
    'Anzeige überspringen',
    'Skip Ad',
    'Skip Ads',
    "Passer l'annonce",
    'Omitir anuncio',
    'Werbung 1 von 3',
    'Ad 1 of 2',
    'Ad 1 of 2 · 0:15',
    'Werbung · 0:23',
    'Werbung (0:23)',
    'Anzeige endet in 12 Sekunden',
    'Ad ends in 5s',
    'Advertisement: 0:14',
    'Noch 12 Sekunden Werbung',
    'Anzeige 2/4',
    'Das Video geht nach der Werbung weiter',
    'Your video will resume after the ad',
    'Publicité 0:12',
    'Passer la pub',
  ])('%s: only during an ad', (s) => expect(readText(s)).toBe('strong'))

  it.each(['Werbung', 'Ad', '• Ad •', 'Advertisement', 'WERBUNG'])('%s: a label', (s) => expect(readText(s)).toBe('label'))

  it.each([
    'Intro überspringen',
    'Skip intro',
    'Nächste Folge startet in 5 Sekunden',
    '0:23 / 45:10',
    'Mad Men 1 of 13',
    'Folge 3 von 8',
    'Adventure Time',
    'Additional audio 0:30',
    'Laden 12 s',
    'Bad Ads Hall 23',
    'Wiedergabe in 5 Sekunden',
    'Download 3 of 8',
    'Werbungskosten 2024',
    'Leader 1/2',
    // On a button: audio description.
    'AD',
    ' AD ',
    // What people say in films.
    "Let's skip the pub tonight",
    'I will see you after the pub',
    'Nach der Anzeige bei der Polizei war alles anders',
  ])('%s: nothing', (s) => expect(readText(s)).toBeNull())

  it('is careful with "Anzeige", which also means display', () => expect(readText('Anzeige')).toBe('weak'))
})

describe('Classes and data on the player', () => {
  it.each([
    'ad-showing',
    'ad-interrupting',
    'jw-flag-ads',
    'vjs-ad-playing',
    'is-ad-playing',
    'isAdPlaying',
    'Player_adBreak__x3f9',
    'player--ad-active',
    'ads-running',
    'in-commercial-break',
    'adPlaying',
  ])('%s', (c) => expect(readClass(c)).toBe(true))

  it.each([
    'player',
    'no-ads-playing',
    'ad-container',
    'ads-enabled',
    'vjs-ad-loading-disabled',
    'ad-ended',
    'loading',
    'shadow-active',
    'read-mode',
    'ad-slot-active',
    'adblock-active',
    'header-is-active',
    'gradient-on',
    'ad-free-mode',
    'ad-markers-visible',
    // The site has ads, but none is running.
    'has-ads',
    'is-ad-supported',
    'ads-on-page',
    'has-ad-slot',
  ])('not %s', (c) => expect(readClass(c)).toBe(false))

  it('reads data attributes', () => {
    expect(readData('data-ad-playing', 'true')).toBe(true)
    expect(readData('data-ad-playing', 'false')).toBe(false)
    expect(readData('data-state', 'ad')).toBe(true)
    expect(readData('data-state', 'playing')).toBe(false)
    expect(readData('data-player-mode', 'ad-break')).toBe(true)
    expect(readData('data-ads-enabled', 'true')).toBe(false)
    expect(readData('data-ad-slot', '1')).toBe(false)
    expect(readData('data-ads', 'true')).toBe(false)
    expect(readData('data-has-ads', 'true')).toBe(false)
  })
})
