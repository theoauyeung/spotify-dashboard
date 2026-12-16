import JSZip from 'jszip'
import { createServerClient } from '@/lib/supabase/server'
import { requestExport, pollExportUntilReady, downloadExport } from './client'
import { normalizeLBListen } from './normalize'
import type { LBListen } from './types'

// Tracking start date as UNIX timestamp
const TRACKING_START_TS = Math.floor(new Date('2026-12-14T00:00:00Z').getTime() / 1000)

export interface ExportResult {
  imported: number
  error: string | null
}

export async function runBulkExport(): Promise<ExportResult> {
  const db = createServerClient()
  let imported = 0

  try {
    // 1. Request export
    const exportId = await requestExport(TRACKING_START_TS)

    // 2. Poll until ready
    await pollExportUntilReady(exportId)

    // 3. Download ZIP
    const buffer = await downloadExport(exportId)

    // 4. Extract and parse JSONL files
    const zip = await JSZip.loadAsync(buffer)
    const listenFiles = Object.keys(zip.files).filter(
      name => name.startsWith('listens/') && name.endsWith('.jsonl')
    )

    for (const filename of listenFiles) {
      const content = await zip.files[filename].async('text')
      const lines = content.trim().split('\n').filter(Boolean)

      const listens: LBListen[] = lines.map(line => JSON.parse(line) as LBListen)
      const rawRows = listens.map(normalizeLBListen)

      // Deduplicate within file — partial indexes can't be PostgREST conflict targets
      const seen = new Set<string>()
      const rows = rawRows.filter(r => {
        if (!r.listenbrainz_id) return true
        if (seen.has(r.listenbrainz_id)) return false
        seen.add(r.listenbrainz_id)
        return true
      })

      // Upsert in batches of 500
      for (let i = 0; i < rows.length; i += 500) {
        const batch = rows.slice(i, i + 500)
        const { error } = await db
          .from('listens')
          .upsert(batch, { ignoreDuplicates: true })
        if (error) throw new Error(`Batch upsert failed for ${filename}: ${error.message}`)
        imported += batch.length
      }
    }

    return { imported, error: null }
  } catch (err) {
    return { imported, error: err instanceof Error ? err.message : String(err) }
  }
}
