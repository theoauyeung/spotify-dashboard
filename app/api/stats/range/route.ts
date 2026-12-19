import { NextRequest, NextResponse } from 'next/server'
import { getStats } from '@/analytics/site/engine'
import { getTimezone } from '@/data/database/settings'
import type { Period } from '@/analytics/site/periods'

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
