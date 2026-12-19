import { NextResponse } from 'next/server'
import { loadRotation } from '@/lib/analytics/rotation'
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

  const { back } = await loadRotation(createServerClient())

  return NextResponse.json({ available: true, data: back }, {
    headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' }
  })
}
