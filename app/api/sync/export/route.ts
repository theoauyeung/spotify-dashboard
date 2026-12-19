import { NextResponse } from 'next/server'
import { denyUnlessAdmin } from '@/app/auth'
import { createServerClient } from '@/data/database/server'
import { runBulkExport } from '@/data/listenbrainz/export'

export async function POST(req: Request) {
  const denied = denyUnlessAdmin(req)
  if (denied) return denied

  const db = createServerClient()

  const { data: logEntry } = await db
    .from('sync_log')
    .insert({ sync_type: 'export', status: 'running' })
    .select()
    .single()

  const result = await runBulkExport()

  await db.from('sync_log').update({
    status: result.error ? 'failed' : 'completed',
    completed_at: new Date().toISOString(),
    listens_imported: result.imported,
    error_message: result.error,
  }).eq('id', logEntry?.id)

  return NextResponse.json(result)
}
