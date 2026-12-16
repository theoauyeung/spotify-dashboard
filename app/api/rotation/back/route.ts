import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getColdStartStatus } from '@/lib/config/settings'

export async function GET() {
  const coldStart = await getColdStartStatus()

  if (!coldStart.backInRotation) {
    const daysNeeded = 60
    return NextResponse.json({
      available: false,
      reason: 'insufficient_history',
      daysOfHistory: coldStart.daysOfHistory,
      daysRemaining: Math.max(0, daysNeeded - coldStart.daysOfHistory),
      message: 'Upload Spotify history to unlock early, or wait until 60 days of tracking has accumulated.',
    }, { headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' } })
  }

  const db = createServerClient()
  const today = new Date().toISOString().split('T')[0]

  const { data } = await db
    .from('rotation_snapshots')
    .select('*')
    .eq('rotation_type', 'back')
    .eq('snapshot_date', today)
    .order('rank', { ascending: true })

  return NextResponse.json({ available: true, data: data ?? [] }, {
    headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' }
  })
}
