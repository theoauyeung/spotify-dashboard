import { NextRequest, NextResponse } from 'next/server'
import { fromZonedTime } from 'date-fns-tz'
import { denyUnlessAdmin } from '@/lib/auth'
import { createServerClient } from '@/lib/supabase/server'
import { getTimezone, getAnalyticsConfigNumber } from '@/lib/config/settings'
import { getStats } from '@/lib/analytics/engine'

// Volume/issue numbering: Jan 2027 = Vol 1 Issue 1; Dec 2026 = partial intro (nulls)
function computeVolumeAndIssue(year: number, month: number): { volume: number | null; issue_number: number | null } {
  if (year === 2026 && month === 12) return { volume: null, issue_number: null }
  // Months since Jan 2027 (0-indexed)
  const monthsOffset = (year - 2027) * 12 + (month - 1)
  return { volume: Math.floor(monthsOffset / 12) + 1, issue_number: (monthsOffset % 12) + 1 }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ year: string; month: string }> }
) {
  const denied = denyUnlessAdmin(req)
  if (denied) return denied

  const { year: yearStr, month: monthStr } = await params
  const year = parseInt(yearStr)
  const month = parseInt(monthStr)

  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: 'Invalid year or month' }, { status: 400 })
  }

  const db = createServerClient()
  const timezone = await getTimezone()
  const topN = await getAnalyticsConfigNumber('monthly_issue.top_n', 10)

  // Compute period bounds for the month in the configured timezone
  const startOfMonth = fromZonedTime(new Date(year, month - 1, 1, 0, 0, 0, 0), timezone)
  const endOfMonth = fromZonedTime(new Date(year, month, 1, 0, 0, 0, 0), timezone)

  const now = new Date()
  const isPartial = endOfMonth > now

  const period = {
    type: 'month' as const,
    start: startOfMonth,
    end: isPartial ? now : endOfMonth,
    label: `${year}-${String(month).padStart(2, '0')}`,
    isPartial,
    trackingStartDate: null,
  }

  const stats = await getStats(period, { timezone, topN })

  // Determine artist/track/album of the month by highest listen share
  const artistOfMonth = stats.topArtists[0]?.name ?? null
  const trackOfMonth = stats.topTracks[0] ? `${stats.topTracks[0].trackName} — ${stats.topTracks[0].artistName}` : null
  const albumOfMonth = stats.topAlbums[0] ? `${stats.topAlbums[0].albumName} — ${stats.topAlbums[0].artistName}` : null

  // Pull today's rotation snapshots
  const today = now.toISOString().slice(0, 10)
  const { data: rotationRows } = await db
    .from('rotation_snapshots')
    .select('*')
    .eq('snapshot_date', today)

  const newInRotation = rotationRows?.filter(r => r.rotation_type === 'new') ?? []
  const backInRotation = rotationRows?.filter(r => r.rotation_type === 'back') ?? []

  // Determine next version number
  const { data: existing } = await db
    .from('monthly_issues')
    .select('version')
    .eq('year', year)
    .eq('month', month)
    .order('version', { ascending: false })
    .limit(1)
    .single()

  const nextVersion = existing ? existing.version + 1 : 1

  const { volume, issue_number } = computeVolumeAndIssue(year, month)

  const { data: inserted, error } = await db
    .from('monthly_issues')
    .insert({
      year,
      month,
      volume,
      issue_number,
      version: nextVersion,
      is_partial: isPartial,
      status: isPartial ? 'draft' : 'published',
      tracking_start_date: stats.period.trackingStartDate,
      overview_stats: stats.overview as any,
      top_artists: stats.topArtists.slice(0, topN) as any,
      top_tracks: stats.topTracks.slice(0, topN) as any,
      top_albums: stats.topAlbums.slice(0, topN) as any,
      artist_of_month: artistOfMonth,
      track_of_month: trackOfMonth,
      album_of_month: albumOfMonth,
      new_in_rotation: newInRotation as any,
      back_in_rotation: backInRotation as any,
      personal_records: stats.records as any,
      period_comparisons: stats.comparison as any,
      listening_heatmap: stats.temporal.heatmap as any,
      generation_params: { timezone, topN, generatedAt: now.toISOString() } as any,
    })
    .select()
    .single()

  if (error) {
    console.error('Failed to insert monthly issue:', error)
    return NextResponse.json({ error: 'Failed to generate issue' }, { status: 500 })
  }

  return NextResponse.json({ issue: inserted }, { status: 201 })
}
