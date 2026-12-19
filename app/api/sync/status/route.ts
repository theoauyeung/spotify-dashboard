import { NextResponse } from 'next/server'
import { createServerClient } from '@/data/database/server'

export async function GET() {
  const db = createServerClient()

  const { data } = await db
    .from('sync_log')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(10)

  return NextResponse.json({ logs: data ?? [] })
}
