import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/data/database/server'

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.ADMIN_SECRET
  if (!secret) return false  // misconfigured — deny all
  const token = req.headers.get('x-admin-secret') ?? req.nextUrl.searchParams.get('secret')
  return !!token && token === secret
}

function isConfigured(): boolean {
  return !!process.env.ADMIN_SECRET
}

// GET /api/admin/artwork — returns all artists and albums with artwork metadata
export async function GET(req: NextRequest) {
  if (!isConfigured()) return NextResponse.json({ error: 'ADMIN_SECRET not configured' }, { status: 503 })
  if (!isAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const db = createServerClient()

  const [artists, albums] = await Promise.all([
    db.from('artists').select('artist_mbid, artist_name, photo_url, photo_source, photo_attribution').order('artist_name'),
    db.from('albums').select('release_group_mbid, mb_title, spotify_release_name, display_name_override, artist_mbid, artwork_url, artwork_source').order('mb_title'),
  ])

  return NextResponse.json({ artists: artists.data, albums: albums.data })
}

// POST /api/admin/artwork — manual override for a single entity
export async function POST(req: NextRequest) {
  if (!isConfigured()) return NextResponse.json({ error: 'ADMIN_SECRET not configured' }, { status: 503 })
  if (!isAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { entityType, entityId, imageUrl, attribution } = await req.json()

  if (!entityType || !entityId || !imageUrl) {
    return NextResponse.json({ error: 'entityType, entityId, imageUrl required' }, { status: 400 })
  }

  const db = createServerClient()

  if (entityType === 'artist') {
    await db.from('artists')
      .update({ photo_url: imageUrl, photo_source: 'manual', photo_attribution: attribution ?? 'manual override' })
      .eq('artist_mbid', entityId)
  } else if (entityType === 'album') {
    await db.from('albums')
      .update({ artwork_url: imageUrl, artwork_source: 'manual' })
      .eq('release_group_mbid', entityId)
  } else {
    return NextResponse.json({ error: 'entityType must be artist or album' }, { status: 400 })
  }

  // Record in artwork_sources
  await db.from('artwork_sources').upsert({
    entity_type: entityType,
    entity_id: entityId,
    provider: 'manual',
    image_url: imageUrl,
    image_type: entityType === 'artist' ? 'profile' : 'front',
    attribution: attribution ?? 'manual override',
    license: 'manual',
    cache_policy: 'permanent',
    is_manual_override: true,
    verified_at: new Date().toISOString(),
  }, { onConflict: 'entity_type,entity_id,provider' })

  return NextResponse.json({ ok: true })
}

// DELETE /api/admin/artwork — clear a manual override, re-enqueue enrichment
export async function DELETE(req: NextRequest) {
  if (!isConfigured()) return NextResponse.json({ error: 'ADMIN_SECRET not configured' }, { status: 503 })
  if (!isAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { entityType, entityId } = await req.json()
  if (!entityType || !entityId) return NextResponse.json({ error: 'entityType and entityId required' }, { status: 400 })

  const db = createServerClient()

  if (entityType === 'artist') {
    await db.from('artists').update({ photo_url: null, photo_source: null, photo_attribution: null }).eq('artist_mbid', entityId)
  } else if (entityType === 'album') {
    await db.from('albums').update({ artwork_url: null, artwork_source: null }).eq('release_group_mbid', entityId)
  }

  // Re-enqueue for enrichment
  await db.from('enrichment_jobs').upsert({
    entity_type: entityType,
    entity_id: entityId,
    priority: 10,
    status: 'pending',
    next_retry_at: new Date().toISOString(),
  }, { onConflict: 'entity_type,entity_id' })

  return NextResponse.json({ ok: true })
}
