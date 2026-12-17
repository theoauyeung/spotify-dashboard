import { describe, it, expect } from 'vitest'
import { aggregateArtists, rankEntities } from '@/lib/analytics/rankings'

describe('aggregateArtists', () => {
  // listen 1: solo Frank Ocean, 4 min. listen 2: Odd Future + Frank Ocean, 2 min.
  const minutes = new Map([['l1', 240_000], ['l2', 120_000]])
  const credits = [
    { listen_id: 'l1', artist_mbid: 'fo', artist_name: 'Frank Ocean' },
    { listen_id: 'l2', artist_mbid: 'of', artist_name: 'Odd Future' },
    { listen_id: 'l2', artist_mbid: 'fo', artist_name: 'Frank Ocean' },
  ]
  const a = aggregateArtists(credits, minutes)
  const fo = a.find(x => x.key === 'fo')!
  const of = a.find(x => x.key === 'of')!

  it('credits full plays and minutes to every collaborator for individual rankings', () => {
    expect(fo.listens).toBe(2)
    expect(fo.ms).toBe(360_000)
    expect(of.ms).toBe(120_000)
  })

  it('splits minutes fractionally for shares, so shares sum to 100%', () => {
    expect(fo.fractionalMs).toBe(300_000)
    expect(of.fractionalMs).toBe(60_000)
    expect(fo.fractionalMs + of.fractionalMs).toBe(360_000)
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
