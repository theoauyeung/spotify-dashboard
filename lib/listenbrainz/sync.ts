import { createServerClient } from '@/lib/supabase/server'
import { fetchListens, delay } from './client'
import { normalizeLBListen } from './normalize'
import { refreshEntitySummaries } from '@/lib/analytics/summaries'

export interface SyncResult {
  imported: number
  maxTsSynced: number | null
  error: string | null
}

// Fetch all new listens since last sync and upsert to DB.
// Returns after all pages are consumed or on error.
export async function runIncrementalSync(): Promise<SyncResult> {
  const db = createServerClient()

  // Get last successful sync checkpoint
  const { data: lastSync } = await db
    .from('sync_log')
    .select('max_ts_synced')
    .eq('status', 'completed')
    .not('max_ts_synced', 'is', null)
    .order('completed_at', { ascending: false })
    .limit(1)
    .single()

  const minTs = lastSync?.max_ts_synced ?? undefined

  let imported = 0
  let maxTsSynced: number | null = null
  const affectedEntities = new Set<string>()

  try {
    while (true) {
      const response = await fetchListens(minTs !== undefined ? minTs : undefined)
      const listens = response.payload.listens

      if (listens.length === 0) break

      const rawRows = listens.map(normalizeLBListen)

      // Deduplicate within batch — partial indexes can't be PostgREST conflict targets
      const seen = new Set<string>()
      const rows = rawRows.filter(r => {
        if (!r.listenbrainz_id) return true
        if (seen.has(r.listenbrainz_id)) return false
        seen.add(r.listenbrainz_id)
        return true
      })

      const { error } = await db
        .from('listens')
        .upsert(rows, { ignoreDuplicates: true })

      if (error) throw new Error(`Upsert failed: ${error.message}`)

      imported += rows.length

      // Track max timestamp for checkpoint
      const pageMax = Math.max(...listens.map(l => l.listened_at))
      if (maxTsSynced === null || pageMax > maxTsSynced) {
        maxTsSynced = pageMax
      }

      // Collect entity IDs for summary refresh
      for (const row of rows) {
        if (row.recording_mbid) affectedEntities.add(`track:${row.recording_mbid}`)
        if (row.artist_mbid) affectedEntities.add(`artist:${row.artist_mbid}`)
        if (row.release_group_mbid) affectedEntities.add(`album:${row.release_group_mbid}`)
      }

      // If fewer than max returned, we've caught up
      if (listens.length < 1000) break

      await delay()
    }

    // Refresh entity summaries for affected entities
    if (affectedEntities.size > 0) {
      await refreshEntitySummaries([...affectedEntities])
    }

    return { imported, maxTsSynced, error: null }
  } catch (err) {
    return {
      imported,
      maxTsSynced: null, // Don't advance checkpoint on failure
      error: err instanceof Error ? err.message : String(err),
    }
  }
}
