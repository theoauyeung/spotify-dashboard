import { createServerClient } from '@/lib/supabase/server'
import {
  fetchRecording, fetchArtist, fetchCoverArtUrl, fetchArtistPhotoUrl, mbDelay,
} from './client'

const BATCH_SIZE = 20

export interface EnrichmentResult {
  tracksEnriched: number
  artistsEnriched: number
  albumsEnriched: number
  errors: number
}

export async function runEnrichmentPass(): Promise<EnrichmentResult> {
  const db = createServerClient()
  const result: EnrichmentResult = { tracksEnriched: 0, artistsEnriched: 0, albumsEnriched: 0, errors: 0 }

  // Find unenriched recording MBIDs from listens
  const { data: unenrichedListens } = await db
    .from('listens')
    .select('recording_mbid, artist_mbid, release_group_mbid')
    .not('recording_mbid', 'is', null)
    .limit(BATCH_SIZE)

  if (!unenrichedListens || unenrichedListens.length === 0) return result

  // Filter to those not yet in tracks table
  const { data: existingTracks } = await db
    .from('tracks')
    .select('recording_mbid')
    .in('recording_mbid', unenrichedListens.map(l => l.recording_mbid!))

  const existingIds = new Set(existingTracks?.map(t => t.recording_mbid) ?? [])
  const toEnrich = unenrichedListens.filter(l => !existingIds.has(l.recording_mbid!))

  for (const listen of toEnrich) {
    try {
      const recording = await fetchRecording(listen.recording_mbid!)
      await mbDelay()

      const artistCredit = recording['artist-credit']?.[0]?.artist
      const release = recording.releases?.[0]
      const releaseGroup = release?.['release-group']

      // Upsert track
      await db.from('tracks').upsert({
        recording_mbid: listen.recording_mbid!,
        track_name: recording.title,
        duration_ms: recording.length ?? null,
        artist_mbid: artistCredit?.id ?? listen.artist_mbid ?? null,
        release_mbid: release?.id ?? null,
        release_group_mbid: releaseGroup?.id ?? listen.release_group_mbid ?? null,
        spotify_track_id: null,
        artwork_url: null,
        artwork_source: null,
        mbid_resolved_at: new Date().toISOString(),
        enriched_at: new Date().toISOString(),
      }, { onConflict: 'recording_mbid', ignoreDuplicates: false })

      result.tracksEnriched++

      // Enrich artist if not already done
      if (artistCredit?.id) {
        const { data: existingArtist } = await db
          .from('artists')
          .select('artist_mbid')
          .eq('artist_mbid', artistCredit.id)
          .single()

        if (!existingArtist) {
          const artist = await fetchArtist(artistCredit.id)
          await mbDelay()

          const wikidataRel = artist.relations?.find(r => r.type === 'wikidata' && r.url?.resource.includes('wikidata.org'))
          const wikidataId = wikidataRel?.url?.resource.split('/').pop() ?? null

          let photoUrl: string | null = null
          let photoAttribution: string | null = null

          if (wikidataId) {
            const photo = await fetchArtistPhotoUrl(wikidataId)
            if (photo) {
              photoUrl = photo.url
              photoAttribution = photo.attribution
            }
          }

          const topTags = (artist.tags ?? [])
            .sort((a, b) => b.count - a.count)
            .slice(0, 5)
            .map(t => t.name)

          await db.from('artists').upsert({
            artist_mbid: artist.id,
            artist_name: artist.name,
            country: artist.country ?? null,
            begin_year: artist['life-span']?.begin
              ? parseInt(artist['life-span'].begin.substring(0, 4))
              : null,
            artist_type: artist.type ?? null,
            genres: topTags,
            photo_url: photoUrl,
            photo_source: photoUrl ? 'wikimedia_commons' : null,
            photo_attribution: photoAttribution,
            enriched_at: new Date().toISOString(),
          }, { onConflict: 'artist_mbid', ignoreDuplicates: false })

          result.artistsEnriched++
        }
      }

      // Enrich album if not already done
      const rgMbid = releaseGroup?.id ?? listen.release_group_mbid
      if (rgMbid) {
        const { data: existingAlbum } = await db
          .from('albums')
          .select('release_group_mbid')
          .eq('release_group_mbid', rgMbid)
          .single()

        if (!existingAlbum) {
          const artworkUrl = await fetchCoverArtUrl(rgMbid)

          await db.from('albums').upsert({
            release_group_mbid: rgMbid,
            release_mbid: release?.id ?? null,
            album_name: release?.title ?? recording.title,
            artist_mbid: artistCredit?.id ?? null,
            release_date: releaseGroup?.['first-release-date'] ?? null,
            album_type: releaseGroup?.['primary-type'] ?? null,
            total_tracks: null,
            artwork_url: artworkUrl,
            artwork_source: artworkUrl ? 'cover_art_archive' : null,
            enriched_at: new Date().toISOString(),
          }, { onConflict: 'release_group_mbid', ignoreDuplicates: false })

          result.albumsEnriched++
        }
      }
    } catch (err) {
      console.error(`Enrichment error for ${listen.recording_mbid}:`, err)
      result.errors++
    }
  }

  return result
}
