import { describe, it, expect } from 'vitest'
import { aggregateArtists, countArtistRoles, rankArtists, rankEntities, type CreditRow } from '@/analytics/site/rankings'

const row = (listen_id: string, key: string, role: CreditRow['role'], credit: number): CreditRow =>
  ({ listen_id, artist_key: key, artist_mbid: key, artist_name: key, role, credit, share: credit })

describe('artist aggregation', () => {
  // Guest appears on three plays, Lead on one solo play.
  const ms = new Map([['l1', 100_000], ['l2', 100_000], ['l3', 100_000], ['l4', 60_000]])
  const credits = [
    ...['l1', 'l2', 'l3'].flatMap(l => [row(l, 'host', 'primary', 0.8), row(l, 'guest', 'featured', 0.2), row(l, 'keys', 'contributor', 0)]),
    row('l4', 'lead', 'primary', 1),
  ]
  const all = aggregateArtists(credits, ms)
  const guest = all.find(a => a.key === 'guest')!

  it('keeps actual appearances apart from the weighted score', () => {
    expect(guest).toMatchObject({ listens: 3, primaryListens: 0, featuredListens: 3, appearanceMs: 300_000 })
    expect(guest.score).toBeCloseTo(0.6)
    expect(guest.ms).toBeCloseTo(60_000)
  })
  it('ranks a solo artist with one play above a guest with three', () => {
    expect(rankArtists(all, 'plays', 10).map(a => a.key)).toEqual(['host', 'lead', 'guest'])
  })
  it('breaks a tie on weighted minutes by weighted streams', () => {
    expect(rankArtists(all, 'minutes', 10).map(a => a.key)).toEqual(['host', 'lead', 'guest'])
  })
  it('shares add up to the total and contributors are left out', () => {
    expect(all.reduce((s, a) => s + a.shareMs, 0)).toBeCloseTo(360_000)
    expect(all.some(a => a.key === 'keys')).toBe(false)
  })
  it('separates primary artists from guests and credit-only names', () => {
    expect(countArtistRoles(credits)).toEqual({ primary: 2, featuredOnly: 1, contributorOnly: 1 })
  })
})

describe('rankEntities', () => {
  const rows = [
    { key: 'a', name: 'A', listens: 10, ms: 1_000 },
    { key: 'b', name: 'B', listens: 2, ms: 9_000 },
    { key: 'c', name: 'C', listens: 2, ms: 1_000 },
  ]
  it('ranks by minutes with plays as tie-break', () => {
    expect(rankEntities(rows, 'minutes', 3).map(r => r.key)).toEqual(['b', 'a', 'c'])
  })
  it('ranks by plays with minutes as tie-break, and truncates', () => {
    expect(rankEntities(rows, 'plays', 2).map(r => r.key)).toEqual(['a', 'b'])
  })
})
