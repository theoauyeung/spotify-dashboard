import { describe, it, expect } from 'vitest'
import { planAlbumLookups, buildListenUpdates } from '@/data/musicbrainz/link-albums'

const listens = [
  { id: 'a', spotify_album_id: 'sp1', release_mbid: null },
  { id: 'b', spotify_album_id: 'sp1', release_mbid: null },
  { id: 'c', spotify_album_id: null, release_mbid: 'rel9' },
  { id: 'd', spotify_album_id: null, release_mbid: null },
  { id: 'e', spotify_album_id: 'sp2', release_mbid: null },
]

describe('planAlbumLookups', () => {
  it('dedupes lookups, prefers Spotify evidence, skips listens with no evidence, and caps the run', () => {
    expect(planAlbumLookups(listens, 10)).toEqual([
      { kind: 'spotify', id: 'sp1' },
      { kind: 'release', id: 'rel9' },
      { kind: 'spotify', id: 'sp2' },
    ])
    expect(planAlbumLookups(listens, 2)).toHaveLength(2)
  })
})

describe('buildListenUpdates', () => {
  it('links every listen sharing a resolved album, marking exact only for a specific release', () => {
    const res = new Map([
      ['spotify:sp1', { releaseGroupMbid: 'rg1', releaseMbid: 'r1', confidence: 'exact' as const }],
      ['release:rel9', { releaseGroupMbid: 'rg9', releaseMbid: 'rel9', confidence: 'inferred' as const }],
      ['spotify:sp2', null],
    ])
    const u = buildListenUpdates(listens, res)
    expect(u.get('a')).toEqual({ release_group_mbid: 'rg1', release_mbid_specific: 'r1', attribution_confidence: 'exact' })
    expect(u.get('b')?.release_group_mbid).toBe('rg1')
    expect(u.get('c')).toEqual({ release_group_mbid: 'rg9', release_mbid_specific: 'rel9', attribution_confidence: 'inferred' })
    expect(u.has('d')).toBe(false)
    expect(u.has('e')).toBe(false)
  })
})
