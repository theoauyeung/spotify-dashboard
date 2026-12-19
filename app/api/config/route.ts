import { NextRequest, NextResponse } from 'next/server'
import { denyUnlessAdmin } from '@/app/auth'
import { createServerClient } from '@/data/database/server'

export async function GET() {
  const db = createServerClient()
  const [{ data: settings }, { data: config }] = await Promise.all([
    db.from('app_settings').select('*'),
    db.from('analytics_config').select('*'),
  ])
  return NextResponse.json({ settings: settings ?? [], config: config ?? [] })
}

export async function PUT(req: NextRequest) {
  const denied = denyUnlessAdmin(req)
  if (denied) return denied

  const db = createServerClient()
  const { type, key, value } = await req.json()

  if (!type || !key || value === undefined) {
    return NextResponse.json({ error: 'type, key, and value required' }, { status: 400 })
  }

  if (type === 'setting') {
    await db.from('app_settings').upsert({ key, value: String(value), updated_at: new Date().toISOString() })
  } else if (type === 'config') {
    await db.from('analytics_config').upsert({ key, value, updated_at: new Date().toISOString() })
  } else {
    return NextResponse.json({ error: 'type must be "setting" or "config"' }, { status: 400 })
  }

  return NextResponse.json({ ok: true })
}
