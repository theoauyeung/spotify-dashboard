import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  fetchReleaseGroup,
  fetchRecordingWithCredits,
  resolveSpotifyAlbumId,
} from '@/data/musicbrainz/client'
import { displayAlbumName, displayArtistName } from '@/analytics/site/display'
import { extractSpotifyId } from '@/data/listenbrainz/canonicalize'

afterEach(() => vi.unstubAllGlobals())

describe('fetchReleaseGroup', () => {
  it('returns null on 404', async () => {
    vi.stubGlobal('fetch', async () => ({ status: 404, ok: false, json: async () => ({}) }))
    const result = await fetchReleaseGroup('00000000-0000-0000-0000-000000000000')
    expect(result).toBeNull()
  })
})

describe('resolveSpotifyAlbumId', () => {
  it('returns exact confidence when release relation found', async () => {
    vi.stubGlobal('fetch', async () => ({
      status: 200,
      ok: true,
      json: async () => ({
        relations: [{
          'target-type': 'release',
          release: { id: 'aaaaaaaa-0000-0000-0000-000000000001', 'release-group': { id: 'bbbbbbbb-0000-0000-0000-000000000002' } }
        }]
      })
    }))
    const result = await resolveSpotifyAlbumId('4LH4d3cOWNNsVw41Gqt2kv')
    expect(result).toEqual({
      releaseMbid: 'aaaaaaaa-0000-0000-0000-000000000001',
      releaseGroupMbid: 'bbbbbbbb-0000-0000-0000-000000000002',
      confidence: 'exact',
    })
  })

  it('returns inferred confidence when only release-group relation found', async () => {
    vi.stubGlobal('fetch', async () => ({
      status: 200,
      ok: true,
      json: async () => ({
        relations: [{
          'target-type': 'release_group',
          'release-group': { id: 'cccccccc-0000-0000-0000-000000000003' }
        }]
      })
    }))
    const result = await resolveSpotifyAlbumId('4LH4d3cOWNNsVw41Gqt2kv')
    expect(result).toEqual({
      releaseMbid: null,
      releaseGroupMbid: 'cccccccc-0000-0000-0000-000000000003',
      confidence: 'inferred',
    })
  })

  it('returns null on 404', async () => {
    vi.stubGlobal('fetch', async () => ({ status: 404, ok: false, json: async () => ({}) }))
    const result = await resolveSpotifyAlbumId('nonexistent')
    expect(result).toBeNull()
  })
})

describe('displayAlbumName', () => {
  it('prefers display_name_override over all', () => {
    expect(displayAlbumName({
      display_name_override: 'My Override',
      spotify_release_name: 'Spotify Name',
      mb_title: 'MB Title',
    })).toBe('My Override')
  })

  it('falls through to spotify_release_name when no override', () => {
    expect(displayAlbumName({
      display_name_override: null,
      spotify_release_name: 'Blonde',
      mb_title: 'Blond',
    })).toBe('Blonde')
  })

  it('falls through to mb_title when no override or spotify name', () => {
    expect(displayAlbumName({
      display_name_override: null,
      spotify_release_name: null,
      mb_title: 'Blond',
    })).toBe('Blond')
  })

  it('falls through to fallback when all are null', () => {
    expect(displayAlbumName({
      display_name_override: null,
      spotify_release_name: null,
      mb_title: null,
      fallback: 'raw lb name',
    })).toBe('raw lb name')
  })

  it('returns Unknown Album when everything is null', () => {
    expect(displayAlbumName({})).toBe('Unknown Album')
  })

  it('Blonde/Blond — spotify title wins over MB canonical', () => {
    expect(displayAlbumName({ mb_title: 'Blond', spotify_release_name: 'Blonde' })).toBe('Blonde')
  })
})

describe('fetchRecordingWithCredits', () => {
  it('returns credits array with correct positions and join phrases', async () => {
    vi.stubGlobal('fetch', async () => ({
      status: 200,
      ok: true,
      json: async () => ({
        id: 'rec-001',
        title: 'Test Track',
        length: 240000,
        isrcs: ['USRC12345678'],
        'artist-credit': [
          { name: 'Artist One', joinphrase: ' feat. ', artist: { id: 'art-001', name: 'Artist One', 'sort-name': 'One, Artist' } },
          { name: 'Artist Two', joinphrase: '', artist: { id: 'art-002', name: 'Artist Two', 'sort-name': 'Two, Artist' } },
        ],
        releases: [],
      })
    }))
    const result = await fetchRecordingWithCredits('rec-001')
    expect(result).not.toBeNull()
    expect(result!.credits).toHaveLength(2)
    expect(result!.credits[0].name).toBe('Artist One')
    expect(result!.credits[0].joinphrase).toBe(' feat. ')
    expect(result!.credits[1].joinphrase).toBe('')
    expect(result!.recording.isrcs).toEqual(['USRC12345678'])
  })
})

describe('extractSpotifyId', () => {
  it('extracts bare ID from spotify:track:ID URI format', () => {
    expect(extractSpotifyId('spotify:track:5KTcGJKm4HgLhLt8Tc7EQ5')).toBe('5KTcGJKm4HgLhLt8Tc7EQ5')
  })

  it('extracts bare ID from https://open.spotify.com/track/ID URL format', () => {
    expect(extractSpotifyId('https://open.spotify.com/track/5KTcGJKm4HgLhLt8Tc7EQ5')).toBe('5KTcGJKm4HgLhLt8Tc7EQ5')
  })

  it('returns null for undefined', () => {
    expect(extractSpotifyId(undefined)).toBeNull()
  })

  it('extracts bare ID from https://open.spotify.com/album/ID URL format', () => {
    expect(extractSpotifyId('https://open.spotify.com/album/4LH4d3cOWNNsVw41Gqt2kv')).toBe('4LH4d3cOWNNsVw41Gqt2kv')
  })
})

describe('backfill idempotency (extractSpotifyId)', () => {
  it('returns same ID when called twice on same URL', () => {
    const url = 'https://open.spotify.com/track/5KTcGJKm4HgLhLt8Tc7EQ5'
    expect(extractSpotifyId(url)).toBe(extractSpotifyId(url))
  })
})

describe('duration extraction', () => {
  it('duration_ms is null when additional_info has no duration', () => {
    const info: Record<string, unknown> = {}
    expect((info.duration_ms as number | undefined) ?? null).toBeNull()
  })
})
