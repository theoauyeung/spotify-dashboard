import { createServerClient } from '@/lib/supabase/server'
import { getAnalyticsConfigNumber } from '@/lib/config/settings'
import { rebuildAllEntitySummaries } from '@/lib/analytics/summaries'
import type { SpotifyHistoryRecord } from './types'
import type { ListenInsert } from '@/lib/supabase/types'

function extractSpotifyId(uri: string | null): string | null {
  if (!uri) return null
  const parts = uri.split(':')
  return parts.length === 3 && parts[1] === 'track' ? parts[2] : null
}

function normalizeSpotifyRecord(record: SpotifyHistoryRecord): ListenInsert | null {
  // Skip podcast episodes
  if (record.episode_name || record.episode_show_name) return null
  // Skip missing track name
  if (!record.master_metadata_track_name || !record.master_metadata_album_artist_name) return null

  const spotifyTrackId = extractSpotifyId(record.spotify_track_uri)

  return {
    listenbrainz_id: null,
    listened_at: new Date(record.ts).toISOString(),
    track_name: record.master_metadata_track_name,
    artist_name: record.master_metadata_album_artist_name,
    album_name: record.master_metadata_album_album_name ?? null,
    recording_mbid: null,
    release_mbid: null,
    release_group_mbid: null,
    artist_mbid: null,
    spotify_track_id: spotifyTrackId,
    source: 'spotify_history',
    raw_data: record as unknown as import('@/lib/supabase/types').Json,
  }
}

export interface SpotifyImportResult {
  parsed: number
  filtered: number
  imported: number
  error: string | null
}

export async function importSpotifyHistory(
  jsonFiles: Array<{ name: string; content: string }>
): Promise<SpotifyImportResult> {
  const db = createServerClient()
  const minMsPlayed = await getAnalyticsConfigNumber('spotify_import.min_ms_played', 30000)

  let parsed = 0
  let filtered = 0
  let imported = 0

  try {
    for (const file of jsonFiles) {
      const records: SpotifyHistoryRecord[] = JSON.parse(file.content)
      parsed += records.length

      const eligible = records.filter(r => r.ms_played >= minMsPlayed)
      filtered += records.length - eligible.length

      const rows = eligible
        .map(normalizeSpotifyRecord)
        .filter((r): r is ListenInsert => r !== null)

      // Upsert in batches of 500 — two conflict targets depending on track ID availability
      const withId = rows.filter(r => r.spotify_track_id !== null)
      const withoutId = rows.filter(r => r.spotify_track_id === null)

      for (let i = 0; i < withId.length; i += 500) {
        const batch = withId.slice(i, i + 500)
        const { error } = await db
          .from('listens')
          .upsert(batch, { onConflict: 'listened_at,spotify_track_id', ignoreDuplicates: true })
        if (error) throw new Error(`Spotify upsert failed: ${error.message}`)
        imported += batch.length
      }

      for (let i = 0; i < withoutId.length; i += 500) {
        const batch = withoutId.slice(i, i + 500)
        const { error } = await db
          .from('listens')
          .upsert(batch, { onConflict: 'listened_at,track_name,artist_name,source', ignoreDuplicates: true })
        if (error) throw new Error(`Spotify fallback upsert failed: ${error.message}`)
        imported += batch.length
      }
    }

    // Rebuild all entity summaries after a full import
    await rebuildAllEntitySummaries()

    return { parsed, filtered, imported, error: null }
  } catch (err) {
    return { parsed, filtered, imported, error: err instanceof Error ? err.message : String(err) }
  }
}
