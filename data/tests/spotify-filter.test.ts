import { describe, it, expect } from 'vitest'
import { historyKey, isHistoryFile, matchStreams, slimRecord, toBatches, type StoredPlay } from '@/data/spotify/history'
import { historyRow, ImportRefused, linesUp, parseBatch } from '@/data/spotify/import'
import type { SpotifyHistoryRecord } from '@/data/spotify/types'

const record = (over: Partial<SpotifyHistoryRecord> = {}): SpotifyHistoryRecord => ({
  ts: '2026-12-15T20:00:00Z', ms_played: 200_000,
  master_metadata_track_name: 'Wings', master_metadata_album_artist_name: 'Lead', master_metadata_album_album_name: 'Album',
  spotify_track_uri: 'spotify:track:abc123', reason_start: null, reason_end: null, skipped: null,
  episode_name: null, episode_show_name: null, ...over,
})
const play = (id: string, listened_at: string, track_name = 'Wings', spotify_track_id: string | null = null): StoredPlay => ({ id, listened_at, track_name, spotify_track_id })
const stream = (ts: string, ms = 200_000, track = 'Wings', trackId: string | null = null) => ({ ts, ms, track, trackId })

describe('reading the export in the browser', () => {
  it('keeps music and drops podcasts, private sessions and broken rows', () => {
    expect(slimRecord(record())).not.toBeNull()
    for (const bad of [{ episode_name: 'E' }, { episode_show_name: 'S' }, { incognito_mode: true }, { master_metadata_track_name: null }, { master_metadata_album_artist_name: null }, { ms_played: 0 }, { ts: 'x' }]) {
      expect(slimRecord(record(bad))).toBeNull()
    }
  })
  it('sends no IP address, country or device', () => {
    const extra = { ...record(), ip_addr: '1.2.3.4', conn_country: 'US', platform: 'ios' }
    expect(JSON.stringify(slimRecord(extra))).not.toMatch(/1\.2\.3\.4|US|ios/)
  })
  it('recognises only the audio files', () => {
    expect(isHistoryFile('Streaming_History_Audio_2024-2025_3.json')).toBe(true)
    expect(isHistoryFile('Streaming_History_Video_2024.json')).toBe(false)
  })
  it('sorts, removes overlaps between files and cuts batches', () => {
    const { batches, total, left } = toBatches([record({ ts: '2026-12-15T21:00:00Z' }), record(), record(), record({ episode_name: 'E' })], 1)
    expect([batches.length, total, left]).toEqual([2, 2, 2])
    expect(batches[0][0].ts).toBe('2026-12-15T20:00:00Z')
  })
})

describe('matching with plays already stored', () => {
  it('matches a play logged at the end or at the start of the stream', () => {
    const s = [stream('2026-12-15T20:00:00Z')]
    expect(matchStreams(s, [play('end', '2026-12-15T20:00:04+00:00')]).get(0)?.id).toBe('end')
    expect(matchStreams(s, [play('start', '2026-12-15T19:56:41+00:00')]).get(0)?.id).toBe('start')
  })
  it('does not match another track, or the same track at another time', () => {
    const s = [stream('2026-12-15T20:00:00Z')]
    expect(matchStreams(s, [play('a', '2026-12-15T20:00:00Z', 'Other'), play('b', '2026-12-15T20:01:00Z')]).size).toBe(0)
  })
  it('pairs a track on repeat one to one', () => {
    const s = [stream('2026-12-15T20:00:00Z'), stream('2026-12-15T20:03:20Z'), stream('2026-12-15T20:06:40Z')]
    const m = matchStreams(s, [play('p1', '2026-12-15T20:00:00Z'), play('p2', '2026-12-15T20:03:20Z')])
    expect([m.get(0)?.id, m.get(1)?.id, m.get(2)?.id]).toEqual(['p1', 'p2', undefined])
  })
  it('matches by Spotify ID or by title without the guest list', () => {
    const s = [stream('2026-12-15T20:00:00Z', 1000, 'Wings (feat. Guest)', 'x1')]
    expect(matchStreams(s, [play('t', '2026-12-15T20:00:00Z', 'WINGS')]).size).toBe(1)
    expect(matchStreams(s, [play('i', '2026-12-15T20:00:00Z', 'Renamed', 'x1')]).size).toBe(1)
  })
  it('stops when the two sources do not line up', () => {
    const stored = Array.from({ length: 30 }, (_, i) => play(`p${i}`, new Date(Date.UTC(2026, 11, 15, 1, i)).toISOString()))
    const from = Date.UTC(2026, 11, 15), to = Date.UTC(2026, 11, 16)
    expect(linesUp(stored, new Set(), from, to)).toBe(false)
    expect(linesUp(stored, new Set(stored.slice(0, 20).map(p => p.id)), from, to)).toBe(true)
    expect(linesUp(stored.slice(0, 5), new Set(), from, to)).toBe(true) // too few to judge
  })
})

describe('storing', () => {
  it('gives a stream the same key every time, with measured play time', () => {
    const s = slimRecord(record())!
    expect(historyRow(s)).toMatchObject({ canonical_key: historyKey(s), duration_ms: 200_000, source: 'spotify_history', spotify_track_id: 'abc123' })
    expect(historyKey({ ...s, ts: '2026-12-15T20:00:00.000Z' })).toBe(historyKey(s))
  })
  it('rejects malformed requests', () => {
    for (const bad of [null, [], 'x', [{}], [{ ts: 'x', ms: 1, track: 'a', artist: 'b' }], [{ ts: '2026-12-15T20:00:00Z', ms: -1, track: 'a', artist: 'b' }]]) {
      expect(() => parseBatch(bad)).toThrow(ImportRefused)
    }
  })
})
