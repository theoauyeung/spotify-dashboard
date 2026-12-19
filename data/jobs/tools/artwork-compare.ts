#!/usr/bin/env node
/**
 * Generates docs/artwork-compare.html — a side-by-side contact sheet
 * comparing previous Wikidata photos with new Deezer photos for each artist,
 * plus a summary of album artwork coverage.
 *
 * Usage: npx tsx data/jobs/tools/artwork-compare.ts
 * Then open docs/artwork-compare.html in your browser.
 */

import { writeFileSync, readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { displayAlbumName } from '@/analytics/site/display'

// Load .env.local manually (dotenv is not a project dependency)
try {
  const env = readFileSync('.env.local', 'utf8')
  for (const line of env.split('\n')) {
    const m = line.match(/^([^#=]+)=(.*)$/)
    if (m) process.env[m[1].trim()] ??= m[2].trim()
  }
} catch { /* running with env vars already set */ }

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY!

async function main() {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('Missing required env vars (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)')
    process.exit(1)
  }

  const db = createClient(SUPABASE_URL, SERVICE_KEY)

  // --- Artists ---
  const { data: artists, error: artistErr } = await db
    .from('artists')
    .select('artist_mbid, artist_name, photo_url, photo_source, photo_confidence, image_broken')
    .order('artist_name')

  if (artistErr) { console.error('Failed to fetch artists:', artistErr.message); process.exit(1) }

  // --- Artwork sources (wikidata + deezer) ---
  const { data: sources, error: srcErr } = await db
    .from('artwork_sources')
    .select('entity_id, provider, image_url, verified_at')
    .eq('entity_type', 'artist')
    .in('provider', ['wikidata', 'deezer'])

  if (srcErr) { console.error('Failed to fetch artwork_sources:', srcErr.message); process.exit(1) }

  // --- Albums ---
  const { data: albums, error: albumErr } = await db
    .from('albums')
    .select('release_group_mbid, mb_title, spotify_release_name, display_name_override, artist_mbid, artwork_url, artwork_source, image_broken')
    .order('mb_title')

  if (albumErr) { console.error('Failed to fetch albums:', albumErr.message); process.exit(1) }

  // Build lookup: mbid → { wikidata?: url, deezer?: url }
  const srcLookup: Record<string, { wikidata?: string; deezer?: string }> = {}
  for (const s of sources ?? []) {
    if (!srcLookup[s.entity_id]) srcLookup[s.entity_id] = {}
    if (s.provider === 'wikidata') srcLookup[s.entity_id].wikidata = s.image_url
    if (s.provider === 'deezer')   srcLookup[s.entity_id].deezer   = s.image_url
  }

  // --- Summary counts ---
  const totalArtists   = (artists ?? []).length
  const withPhoto      = (artists ?? []).filter(a => a.photo_url).length
  const brokenArtists  = (artists ?? []).filter(a => a.image_broken).length
  const totalAlbums    = (albums ?? []).length
  const withArt        = (albums ?? []).filter(a => a.artwork_url).length
  const brokenAlbums   = (albums ?? []).filter(a => a.image_broken).length

  // --- Artist rows ---
  const artistRows = (artists ?? []).map(a => {
    const src        = srcLookup[a.artist_mbid] ?? {}
    const isUpgraded = a.photo_source === 'deezer'
    const isBroken   = a.image_broken === true
    const confidence = a.photo_confidence ?? '—'

    const cell = (url: string | null | undefined, label: string) => url
      ? `<figure><img src="${url}" loading="lazy" onerror="this.parentElement.classList.add('broken')"><figcaption>${label}</figcaption></figure>`
      : `<figure class="missing"><figcaption>${label}<br><small>not found</small></figcaption></figure>`

    return `
      <tr class="${isUpgraded ? 'upgraded' : ''}${isBroken ? ' broken-row' : ''}">
        <td class="name">${escapeHtml(a.artist_name)}<br><small class="conf">${a.photo_source ?? 'none'} · ${confidence}</small></td>
        <td>${cell(src.wikidata, 'Wikidata')}</td>
        <td>${cell(src.deezer,   'Deezer')}</td>
        <td>${cell(a.photo_url,  'Current')}${isBroken ? '<br><span class="broken-badge">broken</span>' : ''}</td>
      </tr>`
  }).join('\n')

  // --- Album cards ---
  const albumCards = (albums ?? []).map(a => {
    const isBroken = a.image_broken === true
    const imgHtml  = a.artwork_url
      ? `<img src="${a.artwork_url}" loading="lazy" onerror="this.classList.add('img-broken')">`
      : `<div class="no-art">no art</div>`
    return `
      <div class="album-card${isBroken ? ' broken-card' : ''}">
        ${imgHtml}
        <div class="card-body">
          <div class="card-title">${escapeHtml(displayAlbumName(a))}</div>
          <div class="card-meta">${a.artwork_source ?? 'no source'}</div>
          ${isBroken ? '<div class="broken-badge">broken</div>' : ''}
        </div>
      </div>`
  }).join('\n')

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Artwork Contact Sheet — Tay Music DB</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body { font-family: system-ui, sans-serif; background: #111; color: #e0e0e0; margin: 0; padding: 24px; }
  h1 { font-size: 20px; font-weight: 700; margin: 0 0 4px; }
  h2 { font-size: 16px; font-weight: 600; margin: 32px 0 12px; border-bottom: 1px solid #333; padding-bottom: 8px; }
  p.meta { font-size: 12px; color: #666; margin: 0 0 24px; }

  /* Summary */
  .summary { display: flex; gap: 24px; flex-wrap: wrap; margin-bottom: 32px; }
  .stat { background: #1a1a1a; border-radius: 8px; padding: 12px 20px; font-size: 13px; }
  .stat strong { display: block; font-size: 22px; font-weight: 700; color: #fff; }
  .stat.broken-stat strong { color: #ff4444; }

  /* Artist comparison table */
  table { border-collapse: collapse; width: 100%; margin-bottom: 48px; }
  th { text-align: left; font-size: 11px; color: #888; padding: 6px 10px; border-bottom: 1px solid #222; }
  td { padding: 8px 10px; border-bottom: 1px solid #1a1a1a; vertical-align: top; }
  td.name { font-size: 13px; font-weight: 500; min-width: 160px; }
  small.conf { font-size: 10px; color: #666; }
  tr.upgraded { background: #0d1a0d; }
  tr.broken-row { outline: 2px solid #ff4444; outline-offset: -2px; }
  figure { margin: 0; display: inline-block; vertical-align: top; }
  figure img { width: 120px; height: 120px; object-fit: cover; border-radius: 4px; display: block; }
  figure figcaption { font-size: 10px; color: #666; margin-top: 4px; text-align: center; }
  figure.missing { width: 120px; height: 120px; background: #1a1a1a; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; text-align: center; color: #555; font-size: 11px; }
  figure.broken img { opacity: 0.3; }
  figure.broken::after { display: block; content: 'broken'; font-size: 10px; color: #ff4444; text-align: center; }

  /* Album grid */
  .album-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; margin-bottom: 48px; }
  .album-card { background: #1a1a1a; border-radius: 8px; overflow: hidden; }
  .album-card.broken-card { border: 2px solid #ff4444; }
  .album-card img { width: 100%; height: 160px; object-fit: cover; display: block; }
  .album-card .no-art { width: 100%; height: 160px; background: #222; display: flex; align-items: center; justify-content: center; color: #555; font-size: 12px; }
  .album-card img.img-broken { opacity: 0.3; }
  .card-body { padding: 8px; }
  .card-title { font-size: 12px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .card-meta { font-size: 10px; color: #888; margin-top: 2px; }
  .broken-badge { display: inline-block; font-size: 10px; color: #ff4444; border: 1px solid #ff4444; border-radius: 3px; padding: 1px 4px; margin-top: 4px; }

  /* Legend */
  .legend { display: flex; gap: 16px; margin-bottom: 16px; font-size: 12px; flex-wrap: wrap; }
  .legend span { padding: 3px 8px; border-radius: 3px; }
  .leg-up { background: #0d1a0d; color: #90ee90; }
  .leg-broken { border: 1px solid #ff4444; color: #ff4444; }
</style>
</head>
<body>
<h1>Artwork Contact Sheet — Tay Music DB</h1>
<p class="meta">Generated ${new Date().toISOString()}</p>

<div class="summary">
  <div class="stat"><strong>${totalArtists}</strong>Total artists</div>
  <div class="stat"><strong>${withPhoto}</strong>With photo</div>
  <div class="stat broken-stat"><strong>${brokenArtists}</strong>Broken artist photos</div>
  <div class="stat"><strong>${totalAlbums}</strong>Total albums</div>
  <div class="stat"><strong>${withArt}</strong>With artwork</div>
  <div class="stat broken-stat"><strong>${brokenAlbums}</strong>Broken album art</div>
</div>

<h2>Artists — Wikidata vs Deezer comparison</h2>
<div class="legend">
  <span class="leg-up">Upgraded to Deezer</span>
  <span class="leg-broken">Broken URL</span>
</div>
<table>
  <thead><tr><th>Artist</th><th>Wikidata</th><th>Deezer</th><th>Current</th></tr></thead>
  <tbody>${artistRows}</tbody>
</table>

<h2>Albums — artwork coverage</h2>
<div class="album-grid">${albumCards}</div>

</body>
</html>`

  writeFileSync('docs/artwork-compare.html', html)
  console.log(`Written docs/artwork-compare.html`)
  console.log(`Artists: ${totalArtists} total, ${withPhoto} with photo, ${brokenArtists} broken`)
  console.log(`Albums:  ${totalAlbums} total, ${withArt} with art, ${brokenAlbums} broken`)
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

main().catch(err => { console.error(err); process.exit(1) })
