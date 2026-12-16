import { describe, it, expect } from 'vitest'
import type { SpotifyHistoryRecord } from '../lib/spotify/types'

// Reproduce the filtering logic from importSpotifyHistory without DB calls
function shouldIncludeRecord(record: SpotifyHistoryRecord, minMsPlayed: number): boolean {
  if (record.episode_name || record.episode_show_name) return false
  if (!record.master_metadata_track_name || !record.master_metadata_album_artist_name) return false
  if ((record.ms_played ?? 0) < minMsPlayed) return false
  return true
}

function makeRecord(overrides: Partial<SpotifyHistoryRecord> = {}): SpotifyHistoryRecord {
  return {
    ts: '2026-12-14T16:00:00Z',
    ms_played: 30000,
    master_metadata_track_name: 'Test Track',
    master_metadata_album_artist_name: 'Test Artist',
    master_metadata_album_album_name: 'Test Album',
    spotify_track_uri: 'spotify:track:abc123',
    reason_start: null,
    reason_end: null,
    skipped: null,
    episode_name: null,
    episode_show_name: null,
    ...overrides,
  }
}

describe('Spotify import filtering', () => {
  it('includes valid music records', () => {
    expect(shouldIncludeRecord(makeRecord(), 1000)).toBe(true)
  })

  it('excludes podcast episodes by episode_name', () => {
    expect(shouldIncludeRecord(makeRecord({ episode_name: 'Episode 1' }), 1000)).toBe(false)
  })

  it('excludes podcast episodes by episode_show_name', () => {
    expect(shouldIncludeRecord(makeRecord({ episode_show_name: 'The Show' }), 1000)).toBe(false)
  })

  it('excludes records with missing track name', () => {
    expect(shouldIncludeRecord(makeRecord({ master_metadata_track_name: null as any }), 1000)).toBe(false)
  })

  it('excludes records with missing artist name', () => {
    expect(shouldIncludeRecord(makeRecord({ master_metadata_album_artist_name: null as any }), 1000)).toBe(false)
  })

  it('excludes records below min_ms_played threshold', () => {
    expect(shouldIncludeRecord(makeRecord({ ms_played: 999 }), 1000)).toBe(false)
    expect(shouldIncludeRecord(makeRecord({ ms_played: 1000 }), 1000)).toBe(true)
  })

  it('excludes records with zero ms_played', () => {
    expect(shouldIncludeRecord(makeRecord({ ms_played: 0 }), 1000)).toBe(false)
  })
})

describe('Spotify file name filtering', () => {
  // Only Streaming_History_Audio_*.json files should be imported
  const validPattern = /^Streaming_History_Audio_.*\.json$/

  it('accepts valid Streaming_History_Audio files', () => {
    expect(validPattern.test('Streaming_History_Audio_2023.json')).toBe(true)
    expect(validPattern.test('Streaming_History_Audio_2023-2024.json')).toBe(true)
    expect(validPattern.test('Streaming_History_Audio_0.json')).toBe(true)
  })

  it('rejects non-audio streaming history files', () => {
    expect(validPattern.test('Streaming_History_Video_2023.json')).toBe(false)
    expect(validPattern.test('Playlist1.json')).toBe(false)
    expect(validPattern.test('YourLibrary.json')).toBe(false)
    expect(validPattern.test('StreamingHistory_music_0.json')).toBe(false)
  })
})
