import { NextRequest, NextResponse } from 'next/server'
import { denyUnlessAdmin } from '@/lib/auth'
import { createServerClient } from '@/lib/supabase/server'
import { importSpotifyHistory } from '@/lib/spotify/import'

export async function POST(req: NextRequest) {
  const denied = denyUnlessAdmin(req)
  if (denied) return denied

  const db = createServerClient()
  const formData = await req.formData()
  const files = formData.getAll('files') as File[]

  if (!files.length) {
    return NextResponse.json({ error: 'No files provided' }, { status: 400 })
  }

  // Only accept Streaming_History_Audio_* JSON files
  const jsonFiles = await Promise.all(
    files
      .filter(f => f.name.startsWith('Streaming_History_Audio_') && f.name.endsWith('.json'))
      .map(async f => ({ name: f.name, content: await f.text() }))
  )

  if (!jsonFiles.length) {
    return NextResponse.json({ error: 'No valid Streaming_History_Audio_*.json files found' }, { status: 400 })
  }

  const { data: logEntry } = await db
    .from('sync_log')
    .insert({ sync_type: 'spotify_import', status: 'running' })
    .select()
    .single()

  const result = await importSpotifyHistory(jsonFiles)

  await db.from('sync_log').update({
    status: result.error ? 'failed' : 'completed',
    completed_at: new Date().toISOString(),
    listens_imported: result.imported,
    error_message: result.error,
  }).eq('id', logEntry?.id)

  return NextResponse.json(result)
}
