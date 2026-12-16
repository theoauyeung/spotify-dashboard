#!/usr/bin/env node
// Local enrichment runner — bypasses Vercel serverless timeouts
// Run with: node scripts/enrich.mjs
//
// Reads from .env.local, queries listens → MusicBrainz → writes to artists/albums/tracks

import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'

// Load .env.local
const envFile = readFileSync('.env.local', 'utf8')
const env = Object.fromEntries(
  envFile.split('\n')
    .filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] })
)

const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY
const UA = 'TayMusicDB/0.1 (theoauyeung@gmail.com)'
const MB_BASE = 'https://musicbrainz.org/ws/2'
const CAA_BASE = 'https://coverartarchive.org'
const MB_DELAY = 1150

const db = createClient(SUPABASE_URL, SERVICE_KEY)

const delay = ms => new Promise(r => setTimeout(r, ms))

async function mbFetch(path) {
  const res = await fetch(`${MB_BASE}${path}`, {
    headers: { 'User-Agent': UA, 'Accept': 'application/json' },
  })
  if (!res.ok) throw new Error(`MusicBrainz ${res.status}: ${path}`)
  return res.json()
}

async function fetchCoverArt(rgMbid) {
  try {
    const res = await fetch(`${CAA_BASE}/release-group/${rgMbid}`, {
      headers: { 'User-Agent': UA }, redirect: 'follow',
    })
    if (!res.ok) return null
    const data = await res.json()
    const front = data.images?.find(img => img.front) ?? data.images?.[0]
    return front?.thumbnails?.['500'] ?? front?.thumbnails?.small ?? front?.image ?? null
  } catch { return null }
}

async function fetchArtistPhoto(wikidataId) {
  try {
    const res = await fetch(
      `https://www.wikidata.org/wiki/Special:EntityData/${wikidataId}.json`,
      { headers: { 'User-Agent': UA } }
    )
    if (!res.ok) return null
    const data = await res.json()
    const entity = data.entities[wikidataId]
    const raw = entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value
    if (!raw) return null
    const fileNameRaw = typeof raw === 'string' ? raw : raw.value
    if (!fileNameRaw) return null
    const fileName = fileNameRaw.replace(/ /g, '_')
    const md5 = createHash('md5').update(fileName).digest('hex')
    const url = `https://upload.wikimedia.org/wikipedia/commons/${md5[0]}/${md5.substring(0, 2)}/${encodeURIComponent(fileName)}`
    return { url, attribution: `Wikimedia Commons / ${wikidataId}` }
  } catch { return null }
}

async function main() {
  // Get all listens with recording MBIDs
  const { data: allListens } = await db
    .from('listens')
    .select('recording_mbid, artist_mbid, release_group_mbid')
    .not('recording_mbid', 'is', null)

  console.log(`Found ${allListens?.length ?? 0} listens with recording MBIDs`)

  // Filter out already-enriched tracks
  const { data: existingTracks } = await db
    .from('tracks')
    .select('recording_mbid')
  const doneSet = new Set(existingTracks?.map(t => t.recording_mbid) ?? [])
  const toEnrich = (allListens ?? []).filter(l => !doneSet.has(l.recording_mbid))

  console.log(`${toEnrich.length} tracks need enrichment (${doneSet.size} already done)`)

  let tracksEnriched = 0, artistsEnriched = 0, albumsEnriched = 0, errors = 0

  for (let i = 0; i < toEnrich.length; i++) {
    const listen = toEnrich[i]
    process.stdout.write(`[${i + 1}/${toEnrich.length}] ${listen.recording_mbid} `)

    try {
      await delay(MB_DELAY)
      const recording = await mbFetch(`/recording/${listen.recording_mbid}?inc=artist-credits+releases+release-groups&fmt=json`)

      const artistCredit = recording['artist-credit']?.[0]?.artist
      const release = recording.releases?.[0]
      const releaseGroup = release?.['release-group']

      await db.from('tracks').upsert({
        recording_mbid: listen.recording_mbid,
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
      }, { onConflict: 'recording_mbid' })
      tracksEnriched++
      process.stdout.write(`track✓ `)

      // Artist
      if (artistCredit?.id) {
        const { data: existingArtist } = await db
          .from('artists').select('artist_mbid').eq('artist_mbid', artistCredit.id).single()

        if (!existingArtist) {
          await delay(MB_DELAY)
          const artist = await mbFetch(`/artist/${artistCredit.id}?inc=tags+url-rels&fmt=json`)

          const wikidataRel = artist.relations?.find(r => r.type === 'wikidata' && r.url?.resource?.includes('wikidata.org'))
          const wikidataId = wikidataRel?.url?.resource?.split('/').pop() ?? null

          let photoUrl = null, photoAttribution = null
          if (wikidataId) {
            const photo = await fetchArtistPhoto(wikidataId)
            if (photo) { photoUrl = photo.url; photoAttribution = photo.attribution }
          }

          const topTags = (artist.tags ?? []).sort((a, b) => b.count - a.count).slice(0, 5).map(t => t.name)

          await db.from('artists').upsert({
            artist_mbid: artist.id,
            artist_name: artist.name,
            country: artist.country ?? null,
            begin_year: artist['life-span']?.begin ? parseInt(artist['life-span'].begin.substring(0, 4)) : null,
            artist_type: artist.type ?? null,
            genres: topTags,
            photo_url: photoUrl,
            photo_source: photoUrl ? 'wikimedia_commons' : null,
            photo_attribution: photoAttribution,
            enriched_at: new Date().toISOString(),
          }, { onConflict: 'artist_mbid' })
          artistsEnriched++
          process.stdout.write(`artist✓ `)
        }
      }

      // Album
      const rgMbid = releaseGroup?.id ?? listen.release_group_mbid
      if (rgMbid) {
        const { data: existingAlbum } = await db
          .from('albums').select('release_group_mbid').eq('release_group_mbid', rgMbid).single()

        if (!existingAlbum) {
          const artworkUrl = await fetchCoverArt(rgMbid)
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
          }, { onConflict: 'release_group_mbid' })
          albumsEnriched++
          process.stdout.write(`album✓`)
        }
      }

      console.log()
    } catch (err) {
      console.log(`ERROR: ${err.message}`)
      errors++
    }
  }

  console.log(`\nDone. tracks=${tracksEnriched} artists=${artistsEnriched} albums=${albumsEnriched} errors=${errors}`)
}

main().catch(err => { console.error(err); process.exit(1) })
