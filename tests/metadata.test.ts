import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  fetchReleaseGroup,
  resolveSpotifyAlbumId,
} from '../lib/enrichment/musicbrainz'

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
