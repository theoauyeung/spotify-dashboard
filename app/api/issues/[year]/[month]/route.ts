import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/data/database/server'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ year: string; month: string }> }
) {
  const { year, month } = await params
  const db = createServerClient()

  const { data } = await db
    .from('monthly_issues')
    .select('*')
    .eq('year', parseInt(year))
    .eq('month', parseInt(month))
    .order('version', { ascending: false })
    .limit(1)
    .single()

  if (!data) {
    return NextResponse.json({ exists: false, year: parseInt(year), month: parseInt(month) })
  }

  return NextResponse.json({ exists: true, issue: data }, {
    headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' }
  })
}
