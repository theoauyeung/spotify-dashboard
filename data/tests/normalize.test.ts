import { describe, it, expect } from 'vitest'
import { normalizeLBListen } from '@/data/listenbrainz/normalize'
import type { LBListen } from '@/data/listenbrainz/types'

function makeLBListen(overrides: Partial<LBListen['track_metadata']['additional_info']> = {}, mapping: Partial<LBListen['track_metadata']['mbid_mapping']> = {}): LBListen {
  return {
    listened_at: 1797264000, // 2026-12-14 16:00 UTC
    recording_msid: 'test-msid-001',
    track_metadata: {
      track_name: 'Test Track',
      artist_name: 'Test Artist',
      release_name: 'Test Album',
      additional_info: {
        recording_mbid: 'rec-mbid-from-info',
        release_mbid: 'rel-mbid-from-info',
        release_group_mbid: 'rg-mbid-from-info',
        artist_mbids: ['artist-mbid-from-info'],
        ...overrides,
      },
      mbid_mapping: mapping as any,
    },
  }
}

describe('normalizeLBListen', () => {
  it('extracts basic fields correctly', () => {
    const result = normalizeLBListen(makeLBListen())
    expect(result.track_name).toBe('Test Track')
    expect(result.artist_name).toBe('Test Artist')
    expect(result.album_name).toBe('Test Album')
    expect(result.source).toBe('listenbrainz')
    expect(result.listenbrainz_id).toBe('test-msid-001')
  })

  it('converts unix timestamp to ISO string', () => {
    const result = normalizeLBListen(makeLBListen())
    expect(result.listened_at).toBe('2026-12-14T16:00:00.000Z')
  })

  it('prefers mbid_mapping over additional_info', () => {
    const result = normalizeLBListen(makeLBListen(
      { recording_mbid: 'rec-from-info' },
      { recording_mbid: 'rec-from-mapping', release_mbid: 'rel-from-mapping', release_group_mbid: 'rg-from-mapping', artist_mbids: ['artist-from-mapping'] }
    ))
    expect(result.recording_mbid).toBe('rec-from-mapping')
    expect(result.artist_mbid).toBe('artist-from-mapping')
    expect(result.release_group_mbid).toBe('rg-from-mapping')
  })

  it('extracts Spotify track ID from URI', () => {
    const result = normalizeLBListen(makeLBListen({ spotify_id: 'spotify:track:4GI4vE2Y7gYVKBPMQzrVEf' } as any))
    expect(result.spotify_track_id).toBe('4GI4vE2Y7gYVKBPMQzrVEf')
  })

  it('returns null spotify_track_id for non-track URIs', () => {
    const result = normalizeLBListen(makeLBListen({ spotify_id: 'spotify:album:xyz' } as any))
    expect(result.spotify_track_id).toBeNull()
  })

  it('returns null spotify_track_id when no URI', () => {
    const result = normalizeLBListen(makeLBListen())
    expect(result.spotify_track_id).toBeNull()
  })

  it('returns null MBIDs when missing from both sources', () => {
    const result = normalizeLBListen({
      listened_at: 1734220800,
      recording_msid: 'msid',
      track_metadata: {
        track_name: 'T',
        artist_name: 'A',
        release_name: undefined,
        additional_info: {},
        mbid_mapping: undefined,
      },
    })
    expect(result.recording_mbid).toBeNull()
    expect(result.artist_mbid).toBeNull()
    expect(result.release_group_mbid).toBeNull()
    expect(result.album_name).toBeNull()
  })
})
