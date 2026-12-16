import { NextRequest, NextResponse } from 'next/server'
import { getStats } from '@/lib/analytics/engine'
import { getTimezone } from '@/lib/config/settings'
import type { Period } from '@/lib/analytics/periods'

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl
  const start = searchParams.get('start')
  const end = searchParams.get('end')

  if (!start || !end) {
    return NextResponse.json({ error: 'start and end query params required (ISO 8601)' }, { status: 400 })
  }

  const timezone = await getTimezone()
  const period: Period = {
    type: 'range',
    start: new Date(start),
    end: new Date(end),
    label: `${start} – ${end}`,
    isPartial: false,
    trackingStartDate: null,
  }

  const stats = await getStats(period, { timezone })
  return NextResponse.json(stats, {
    headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' }
  })
}
