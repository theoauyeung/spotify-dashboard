import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { runIncrementalSync } from '@/lib/listenbrainz/sync'
import { runEnrichmentPass } from '@/lib/musicbrainz/enrichment'

export async function POST() {
  const db = createServerClient()

  // Guard: reject if a sync is already running
  const { data: running } = await db
    .from('sync_log')
    .select('id')
    .eq('status', 'running')
    .gt('started_at', new Date(Date.now() - 10 * 60 * 1000).toISOString()) // within last 10min
    .single()

  if (running) {
    return NextResponse.json({ error: 'Sync already in progress' }, { status: 409 })
  }

  // Create sync log entry
  const { data: logEntry } = await db
    .from('sync_log')
    .insert({ sync_type: 'incremental', status: 'running' })
    .select()
    .single()

  const logId = logEntry?.id

  const result = await runIncrementalSync()

  // Update sync log
  await db.from('sync_log').update({
    status: result.error ? 'failed' : 'completed',
    completed_at: new Date().toISOString(),
    listens_imported: result.imported,
    max_ts_synced: result.maxTsSynced,
    error_message: result.error,
  }).eq('id', logId)

  // Kick off enrichment pass in background (non-blocking)
  if (!result.error) {
    runEnrichmentPass().catch(err =>
      console.error('Enrichment pass error:', err)
    )
  }

  return NextResponse.json({
    imported: result.imported,
    maxTsSynced: result.maxTsSynced,
    error: result.error,
  })
}

// Vercel Cron calls GET
export const GET = POST
