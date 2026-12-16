import { createServerClient } from '@/lib/supabase/server'
import { fetchListens, delay } from './client'
import { normalizeLBListen, extractArtistCredits } from './normalize'
import { refreshEntitySummaries } from '@/lib/analytics/summaries'
import type { LBListen } from './types'

export interface SyncResult {
  imported: number
  maxTsSynced: number | null
  error: string | null
}

export async function runIncrementalSync(): Promise<SyncResult> {
  const db = createServerClient()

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

      // Upsert artist credits for each inserted listen
      await upsertArtistCredits(db, listens, rows.map(r => r.listenbrainz_id).filter(Boolean) as string[])

      imported += rows.length

      const pageMax = Math.max(...listens.map(l => l.listened_at))
      if (maxTsSynced === null || pageMax > maxTsSynced) maxTsSynced = pageMax

      for (const row of rows) {
        if (row.recording_mbid) affectedEntities.add(`track:${row.recording_mbid}`)
        if (row.artist_mbid) affectedEntities.add(`artist:${row.artist_mbid}`)
        if (row.release_group_mbid) affectedEntities.add(`album:${row.release_group_mbid}`)
      }

      if (listens.length < 1000) break
      await delay()
    }

    if (affectedEntities.size > 0) {
      await refreshEntitySummaries([...affectedEntities])
    }

    return { imported, maxTsSynced, error: null }
  } catch (err) {
    return {
      imported,
      maxTsSynced: null,
      error: err instanceof Error ? err.message : String(err),
    }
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
