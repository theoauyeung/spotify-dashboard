import { describe, it, expect } from 'vitest'
import { mergeListenAttribution } from '@/data/listenbrainz/attribution'

const stored = {
  attribution_confidence: 'exact' as const,
  release_mbid_specific: 'rel-1',
  spotify_album_id: 'sp-1',
  release_mbid: null,
  duration_ms: 200_000,
}

describe('mergeListenAttribution', () => {
  it('keeps a verified attribution when the re-fetched listen carries the same evidence', () => {
    const r = mergeListenAttribution(stored, { attribution_confidence: 'inferred', spotify_album_id: 'sp-1', release_mbid: null, duration_ms: 200_000 })
    expect(r.attribution_confidence).toBe('exact')
    expect(r).not.toHaveProperty('release_mbid_specific')
  })

  it('keeps a verified attribution when the re-fetched listen has less evidence', () => {
    const r = mergeListenAttribution(stored, { attribution_confidence: 'unresolved', spotify_album_id: null, release_mbid: null, duration_ms: null })
    expect(r.attribution_confidence).toBe('exact')
    expect(r.spotify_album_id).toBe('sp-1')
    expect(r.duration_ms).toBe(200_000)
  })

  it('accepts a downgrade only on contradictory evidence, and clears the stale release', () => {
    const r = mergeListenAttribution(stored, { attribution_confidence: 'inferred', spotify_album_id: 'sp-2', release_mbid: null, duration_ms: 200_000 })
    expect(r.attribution_confidence).toBe('inferred')
    expect(r.spotify_album_id).toBe('sp-2')
    expect(r.release_mbid_specific).toBeNull()
  })

  it('upgrades freely', () => {
    const r = mergeListenAttribution({ ...stored, attribution_confidence: 'unresolved', release_mbid_specific: null, spotify_album_id: null },
      { attribution_confidence: 'inferred', spotify_album_id: 'sp-9', release_mbid: null, duration_ms: null })
    expect(r.attribution_confidence).toBe('inferred')
    expect(r.spotify_album_id).toBe('sp-9')
  })

  it('passes incoming through for a new listen', () => {
    const inc = { attribution_confidence: 'inferred' as const, spotify_album_id: 'sp-1', release_mbid: null, duration_ms: 1 }
    expect(mergeListenAttribution(null, inc)).toEqual(inc)
  })
})
