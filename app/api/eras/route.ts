import { NextResponse } from 'next/server'
import { denyUnlessAdmin } from '@/app/auth'
import { createServerClient } from '@/data/database/server'
import { getColdStartStatus } from '@/data/database/settings'

export async function GET() {
  const coldStart = await getColdStartStatus()

  if (!coldStart.musicalEras) {
    return NextResponse.json({
      available: false,
      reason: 'insufficient_history',
      daysOfHistory: coldStart.daysOfHistory,
      daysRemaining: Math.max(0, 90 - coldStart.daysOfHistory),
      message: 'Musical Eras requires 90 days of listening history. Upload Spotify history to unlock early.',
    }, { headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' } })
  }

  const db = createServerClient()
  const { data } = await db
    .from('musical_eras')
    .select('*')
    .order('start_date', { ascending: true })

  return NextResponse.json({ available: true, eras: data ?? [] }, {
    headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' }
  })
}

export async function PATCH(req: Request) {
  const denied = denyUnlessAdmin(req)
  if (denied) return denied

  const db = createServerClient()
  const { id, title, description } = await req.json()

  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const { data, error } = await db
    .from('musical_eras')
    .update({ title, description, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}
