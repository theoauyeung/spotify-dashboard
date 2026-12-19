#!/usr/bin/env node
/**
 * One-time artwork upgrade pass.
 *
 * Runs Deezer lookup for all existing artists and upgrades photos where the
 * identity can be verified. Respects manual overrides. Run once after deploying
 * the new Deezer provider; subsequent new artists are handled by enrich.ts.
 *
 * Usage: npx tsx --tsconfig tsconfig.workers.json data/jobs/tools/artwork-upgrade.ts
 */

import { createWorkerClient } from '@/data/listenbrainz/ingest'
import { getDeezerArtistPhoto } from '@/data/artwork/deezer'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY!
const MB_DELAY_MS  = 1150

function delay(ms: number) { return new Promise(r => setTimeout(r, ms)) }

async function main() {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('Missing required env vars'); process.exit(1)
  }
  const db = createWorkerClient(SUPABASE_URL, SERVICE_KEY)

  const { data: artists } = await db
    .from('artists')
    .select('artist_mbid, artist_name, photo_source, photo_confidence')
    .order('artist_name')

  if (!artists?.length) { console.log('No artists found'); return }

  console.log(`Upgrading ${artists.length} artists…\n`)
  let upgraded = 0, skipped = 0, notFound = 0, failed = 0

  for (const artist of artists) {
    if (artist.photo_source === 'manual') {
      process.stdout.write(`  [SKIP] ${artist.artist_name} — manual override\n`)
      skipped++
      continue
    }

    process.stdout.write(`  ${artist.artist_name}… `)

    // Fetch MB data for URL relations (rate-limited)
    await delay(MB_DELAY_MS)
    let mbRelations: Array<{ type: string; url?: { resource: string } }> = []
    try {
      const res = await fetch(
        `https://musicbrainz.org/ws/2/artist/${artist.artist_mbid}?inc=url-rels&fmt=json`,
        { headers: { 'User-Agent': 'TayMusicDB/0.1 (https://tay-music-db.vercel.app)', Accept: 'application/json' } }
      )
      if (res.ok) {
        const data = await res.json() as { relations?: typeof mbRelations }
        mbRelations = data.relations ?? []
      }
    } catch { /* non-fatal */ }

    const deezer = await getDeezerArtistPhoto(artist.artist_name, mbRelations)
    if (!deezer) {
      process.stdout.write(`no Deezer result\n`)
      notFound++
      continue
    }

    // Only upgrade if: confidence='verified', OR current photo is missing/placeholder
    const currentMissing = !artist.photo_source || artist.photo_source === 'placeholder' || !artist.photo_confidence
    const shouldUpgrade = deezer.confidence === 'verified' || currentMissing

    if (!shouldUpgrade) {
      process.stdout.write(`skip (name-match, existing photo OK)\n`)
      skipped++
      continue
    }

    const attribution = `${deezer.attribution} — ${deezer.deezerArtistUrl}`
    const { error: artistErr } = await db.from('artists').update({
      photo_url: deezer.photoUrl,
      photo_source: 'deezer',
      photo_attribution: attribution,
      photo_confidence: deezer.confidence,
      enriched_at: new Date().toISOString(),
    }).eq('artist_mbid', artist.artist_mbid)

    if (artistErr) {
      process.stdout.write(`✗ DB error: ${artistErr.message}\n`)
      failed++
      continue
    }

    const { error: sourcesErr } = await db.from('artwork_sources').upsert({
      entity_type: 'artist',
      entity_id: artist.artist_mbid,
      provider: 'deezer',
      provider_entity_id: deezer.deezerId,
      image_url: deezer.photoUrl,
      image_type: 'profile',
      attribution,
      license: 'Non-commercial use with attribution',
      cache_policy: deezer.confidence === 'verified' ? 'permanent' : 'refresh_30d',
      verified_at: new Date().toISOString(),
    }, { onConflict: 'entity_type,entity_id,provider' })

    if (sourcesErr) {
      process.stdout.write(`⚠ artwork_sources write failed: ${sourcesErr.message}\n`)
      // still count as upgraded since the main row was written
    }

    process.stdout.write(`✓ ${deezer.confidence}\n`)
    upgraded++
  }

  console.log(`\nDone: ${upgraded} upgraded, ${skipped} skipped, ${notFound} no Deezer result, ${failed} DB errors`)
}

main().catch(err => { console.error(err); process.exit(1) })
