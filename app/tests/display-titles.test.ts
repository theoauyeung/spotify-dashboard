import { describe, it, expect } from 'vitest'
import { displayTitle, fullTitleHint } from '@/app/components/titles'

describe('displayTitle', () => {
  it.each([
    ['Draw You Out - From The Hunger Games: Sunrise on the Reaping - The Album', 'Draw You Out'],
    ['Slide Away - Remastered', 'Slide Away'],
    ['"Heroes" - 2017 Remaster', '"Heroes"'],
    ['Wonderwall - Remastered 2014', 'Wonderwall'],
    ['Christmas Eve - Bonus Track', 'Christmas Eve'],
    ['FIND YOUR WINGS (feat. Roy Ayers, Sydney Bennett & Kali Uchis)', 'FIND YOUR WINGS'],
    ['Can\'t Get Over Losing You (feat. Portraits Of Tracy)', 'Can\'t Get Over Losing You'],
    ['Bobby in Phoenix (feat. Bobby Womack)', 'Bobby in Phoenix'],
    ['Song [with Someone]', 'Song'],
  ])('%s → %s', (input, out) => expect(displayTitle(input)).toBe(out))

  it.each([
    'Dance Yrself Clean',
    'All My Friends',
    '(What\'s The Story) Morning Glory?',
    'Love Song - Live',
    'the BLACK seminole.',
    'Run - From',
  ])('leaves %s alone', t => expect(displayTitle(t)).toBe(t))

  it('never returns an empty string', () => {
    expect(displayTitle('(feat. X)')).toBe('(feat. X)')
  })

  it('gives the full title as a hint only when shortened', () => {
    expect(fullTitleHint('Slide Away - Remastered')).toBe('Slide Away - Remastered')
    expect(fullTitleHint('All My Friends')).toBeUndefined()
  })
})
