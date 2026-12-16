import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.ADMIN_SECRET
  if (!secret) return false
  const token = req.headers.get('x-admin-secret') ?? req.nextUrl.searchParams.get('secret')
  return !!token && token === secret
}

function isConfigured(): boolean { return !!process.env.ADMIN_SECRET }

// GET /api/admin/artwork/coverage — returns artwork coverage stats
export async function GET(req: NextRequest) {
  if (!isConfigured()) return NextResponse.json({ error: 'ADMIN_SECRET not configured' }, { status: 503 })
  if (!isAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const db = createServerClient()

  const [
    { count: totalArtists },
    { count: artistsWithPhoto },
    { count: brokenArtists },
    { count: totalAlbums },
    { count: albumsWithArt },
    { count: brokenAlbums },
  ] = await Promise.all([
    db.from('artists').select('*', { count: 'exact', head: true }),
    db.from('artists').select('*', { count: 'exact', head: true })
      .not('photo_url', 'is', null)
      .eq('image_broken', false),
    db.from('artists').select('*', { count: 'exact', head: true })
      .eq('image_broken', true),
    db.from('albums').select('*', { count: 'exact', head: true }),
    db.from('albums').select('*', { count: 'exact', head: true })
      .not('artwork_url', 'is', null)
      .eq('image_broken', false),
    db.from('albums').select('*', { count: 'exact', head: true })
      .eq('image_broken', true),
  ])

  const artistTotal = totalArtists ?? 0
  const albumTotal = totalAlbums ?? 0

  return NextResponse.json({
    artists: {
      total: artistTotal,
      withPhoto: artistsWithPhoto ?? 0,
      broken: brokenArtists ?? 0,
      coveragePct: artistTotal > 0
        ? Math.round(((artistsWithPhoto ?? 0) / artistTotal) * 1000) / 10
        : 0,
    },
    albums: {
      total: albumTotal,
      withArt: albumsWithArt ?? 0,
      broken: brokenAlbums ?? 0,
      coveragePct: albumTotal > 0
        ? Math.round(((albumsWithArt ?? 0) / albumTotal) * 1000) / 10
        : 0,
    },
  })
}
