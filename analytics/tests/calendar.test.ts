import { describe, it, expect } from 'vitest'
import { apportionMinutes, bucketSpecs, buildCalendar, mondayOf, weekday, type CalendarListen } from '@/analytics/site/calendar'
import type { CreditRow } from '@/analytics/site/rankings'

const TZ = 'America/Los_Angeles'

function listen(id: string, at: string, track: string, artist: string, rg: string | null = null): CalendarListen {
  return { id, listened_at: at, track_name: track, artist_name: artist, album_name: rg ? `Album ${rg}` : null, recording_mbid: `rec-${track}`, release_group_mbid: rg, song_key: `rec-${track}` }
}

describe('bucketSpecs', () => {
  it('splits December 2026 into Monday-start weeks clipped to the month', () => {
    const { unit, specs } = bucketSpecs('month', '2026-12-01', '2026-12-31')
    expect(unit).toBe('week')
    expect(specs.map(s => [s.start, s.end])).toEqual([
      ['2026-12-01', '2026-12-06'], // Tue–Sun: the week began on Mon 30 Nov
      ['2026-12-07', '2026-12-13'],
      ['2026-12-14', '2026-12-20'],
      ['2026-12-21', '2026-12-27'],
      ['2026-12-28', '2026-12-31'], // runs into January; clipped
    ])
    expect(specs[0].anchor).toBe('2026-11-30')
    expect(specs.every(s => weekday(s.anchor) === 0)).toBe(true)
  })

  it('gives a week seven days, Monday to Sunday', () => {
    const { unit, specs } = bucketSpecs('week', '2026-12-14', '2026-12-20')
    expect(unit).toBe('day')
    expect(specs.map(s => s.start)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
  })

  it('gives a year twelve months with correct month ends', () => {
    const { unit, specs } = bucketSpecs('year', '2028-01-01', '2028-12-31')
    expect(unit).toBe('month')
    expect(specs).toHaveLength(12)
    expect(specs[1]).toMatchObject({ start: '2028-02-01', end: '2028-02-29' }) // leap year
    expect(specs[11]).toMatchObject({ start: '2028-12-01', end: '2028-12-31' })
  })

  it('mondayOf handles Sundays', () => {
    expect(mondayOf('2026-12-20')).toBe('2026-12-14')
    expect(mondayOf('2026-12-14')).toBe('2026-12-14')
  })
})

describe('apportionMinutes', () => {
  it('sums exactly to the rounded total', () => {
    const ms = [90_000, 90_000, 90_000] // 1.5 min each, 4.5 → 5 total
    const out = apportionMinutes(ms)
    expect(out.reduce((a, b) => a + b, 0)).toBe(Math.round(270_000 / 60_000))
    expect(out).toEqual([2, 2, 1])
  })
  it('keeps zero buckets at zero', () => {
    expect(apportionMinutes([0, 600_000, 0])).toEqual([0, 10, 0])
  })
})

describe('buildCalendar', () => {
  const { specs } = bucketSpecs('week', '2026-12-14', '2026-12-20')
  const listens = [
    // 2026-12-15 07:30Z is still Monday 14 Dec in Los Angeles
    listen('a', '2026-12-15T07:30:00Z', 'Dance Yrself Clean', 'LCD Soundsystem', 'rg-1'),
    listen('b', '2026-12-15T20:00:00Z', 'Dance Yrself Clean', 'LCD Soundsystem', 'rg-1'),
    listen('c', '2026-12-15T21:00:00Z', 'Slide Away', 'Oasis', 'rg-2'),
    listen('d', '2026-12-16T20:00:00Z', 'Slide Away', 'Oasis', 'rg-2'),
  ]
  const solo = (listen_id: string, artist_mbid: string, artist_name: string): CreditRow =>
    ({ listen_id, artist_key: artist_mbid, artist_mbid, artist_name, role: 'primary', credit: 1, share: 1 })
  const credits: CreditRow[] = [
    solo('a', 'lcd', 'LCD Soundsystem'),
    solo('b', 'lcd', 'LCD Soundsystem'),
    solo('c', 'oasis', 'Oasis'),
    solo('d', 'oasis', 'Oasis'),
  ]
  const ms = new Map([['a', 500_000], ['b', 500_000], ['c', 400_000], ['d', 330_000]])
  const cal = buildCalendar(specs, listens, credits, ms, TZ, '2026-12-17', '2026-12-14')

  it('buckets by local date in the archive timezone', () => {
    expect(cal.map(b => b.plays)).toEqual([1, 2, 1, 0, 0, 0, 0])
  })

  it('reconciles with the period totals', () => {
    expect(cal.reduce((s, b) => s + b.plays, 0)).toBe(listens.length)
    const totalMs = [...ms.values()].reduce((a, b) => a + b, 0)
    expect(cal.reduce((s, b) => s + b.minutes, 0)).toBe(Math.round(totalMs / 60_000))
  })

  it('summarises each day: tops, uniques', () => {
    const tue = cal[1]
    expect(tue.topArtist?.name).toBe('LCD Soundsystem') // tie on plays → more minutes
    expect(tue.topTrack?.name).toBe('Dance Yrself Clean')
    expect(tue.uniqueArtists).toBe(2)
    expect(tue.uniqueTracks).toBe(2)
    expect(tue.topAlbum?.rgMbid).toBe('rg-1')
  })

  it('marks today, future days and zero days distinctly', () => {
    expect(cal[3]).toMatchObject({ key: '2026-12-17', isCurrent: true, state: 'active', plays: 0 })
    expect(cal[4].state).toBe('future')
    expect(cal[0].state).toBe('active')
  })

  it('marks days before tracking began', () => {
    const early = buildCalendar(bucketSpecs('week', '2026-12-07', '2026-12-13').specs, [], [], new Map(), TZ, '2026-12-17', '2026-12-14')
    expect(early.every(b => b.state === 'before-tracking')).toBe(true)
  })

  it('counts only this month’s days in a straddling week', () => {
    const month = bucketSpecs('month', '2026-12-01', '2026-12-31').specs
    const jan = listen('j', '2027-01-02T20:00:00Z', 'X', 'Y')
    const dec = listen('k', '2026-12-30T20:00:00Z', 'X', 'Y')
    const out = buildCalendar(month, [dec, jan], [], new Map([['j', 60_000], ['k', 60_000]]), TZ, '2027-01-05', '2026-12-14')
    expect(out.at(-1)?.plays).toBe(1)
  })
})
