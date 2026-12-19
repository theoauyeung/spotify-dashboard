import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { denyUnlessAdmin } from '@/app/auth'
import { finishImport, importBatch, ImportRefused, parseBatch } from '@/data/spotify/import'

export const maxDuration = 300

/**
 * Spotify history, sent by the browser in batches:
 *   { streams: HistoryStream[] }   adds one batch
 *   { finish: true, added: n }     after the last one
 * Every step can be repeated safely, so a broken import is simply run again.
 */
export async function POST(req: NextRequest) {
  const denied = denyUnlessAdmin(req)
  if (denied) return denied

  const body = await req.json().catch(() => null)
  try {
    if (body?.finish === true) {
      await finishImport(Number.isInteger(body.added) ? body.added : 0)
      revalidatePath('/', 'layout')
      return NextResponse.json({ ok: true })
    }
    return NextResponse.json(await importBatch(parseBatch(body?.streams)))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (!(err instanceof ImportRefused)) console.error('Spotify import:', message)
    return NextResponse.json({ error: message }, { status: err instanceof ImportRefused ? 422 : 500 })
  }
}
