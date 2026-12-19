import JSZip from 'jszip'
import { createServerClient } from '@/data/database/server'
import { requestExport, pollExportUntilReady, downloadExport } from './client'
import { normalizeLBListen, extractArtistCredits } from './normalize'
import type { LBListen } from './types'

// Pull full history from tracking start (epoch 0 = all time)
const TRACKING_START_TS = 0

export interface ExportResult {
  imported: number
  error: string | null
}

export async function runBulkExport(): Promise<ExportResult> {
  const db = createServerClient()
  let imported = 0

  try {
    const exportId = await requestExport(TRACKING_START_TS)
    await pollExportUntilReady(exportId)
    const buffer = await downloadExport(exportId)

    const zip = await JSZip.loadAsync(buffer)
    const listenFiles = Object.keys(zip.files).filter(
      name => name.startsWith('listens/') && name.endsWith('.jsonl')
    )

    for (const filename of listenFiles) {
      const content = await zip.files[filename].async('text')
      const lines = content.trim().split('\n').filter(Boolean)
      const listens: LBListen[] = lines.map(line => JSON.parse(line) as LBListen)

      const rawRows = listens.map(normalizeLBListen)
      const seen = new Set<string>()
      const rows = rawRows.filter(r => {
        if (!r.listenbrainz_id) return true
        if (seen.has(r.listenbrainz_id)) return false
        seen.add(r.listenbrainz_id)
        return true
      })

      for (let i = 0; i < rows.length; i += 500) {
        const batch = rows.slice(i, i + 500)
        const batchListens = listens.slice(i, i + 500)
        const { error } = await db
          .from('listens')
          .upsert(batch, { ignoreDuplicates: true })
        if (error) throw new Error(`Batch upsert failed for ${filename}: ${error.message}`)

        // Upsert artist credits for this batch
        const ids = batch.map(r => r.listenbrainz_id).filter(Boolean) as string[]
        await upsertArtistCredits(db, batchListens, ids)
        imported += batch.length
      }
    }

    return { imported, error: null }
  } catch (err) {
    return { imported, error: err instanceof Error ? err.message : String(err) }
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function upsertArtistCredits(db: any, listens: LBListen[], listenbrainzIds: string[]) {
  if (listenbrainzIds.length === 0) return

  const { data: dbListens } = await db
    .from('listens')
    .select('id, listenbrainz_id')
    .in('listenbrainz_id', listenbrainzIds)

  if (!dbListens || dbListens.length === 0) return

  const idMap: Record<string, string> = {}
  for (const row of dbListens) idMap[row.listenbrainz_id] = row.id

  const creditRows: Array<{
    listen_id: string
    position: number
    artist_mbid: string | null
    artist_name: string
    credit_name: string | null
    join_phrase: string | null
  }> = []

  for (const listen of listens) {
    const listenId = idMap[listen.recording_msid]
    if (!listenId) continue
    const credits = extractArtistCredits(listen)
    for (const c of credits) {
      creditRows.push({ listen_id: listenId, ...c })
    }
  }

  if (creditRows.length > 0) {
    await db.from('listen_artist_credits').upsert(creditRows, { ignoreDuplicates: true })
  }
}
