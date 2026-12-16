import { createServerClient } from '@/lib/supabase/server'

// Refresh entity_listen_summary for a set of entity keys ("type:id")
export async function refreshEntitySummaries(entityKeys: string[]): Promise<void> {
  const db = createServerClient()

  const groups: Record<string, string[]> = { track: [], artist: [], album: [] }
  for (const key of entityKeys) {
    const [type, id] = key.split(':', 2)
    if (type in groups) groups[type].push(id)
  }

  await Promise.all([
    groups.track.length > 0 && refreshForType(db, 'track', 'recording_mbid', groups.track),
    groups.artist.length > 0 && refreshForType(db, 'artist', 'artist_mbid', groups.artist),
    groups.album.length > 0 && refreshForType(db, 'album', 'release_group_mbid', groups.album),
  ])
}

async function refreshForType(
  db: ReturnType<typeof createServerClient>,
  entityType: string,
  mbidColumn: string,
  ids: string[]
): Promise<void> {
  // Compute summary from raw listens for each entity ID
  const { data, error } = await db.rpc('compute_entity_summaries', {
    p_entity_type: entityType,
    p_mbid_column: mbidColumn,
    p_ids: ids,
  })

  if (error) {
    console.error(`Entity summary refresh failed for ${entityType}:`, error.message)
    return
  }

  if (!data || (data as unknown[]).length === 0) return

  await db.from('entity_listen_summary').upsert(
    (data as unknown[]).map((row: unknown) => ({
      ...(row as Record<string, unknown>),
      updated_at: new Date().toISOString(),
    })),
    { onConflict: 'entity_type,entity_id' }
  )
}

// Full rebuild of all entity summaries (run after Spotify import)
export async function rebuildAllEntitySummaries(): Promise<void> {
  const db = createServerClient()
  await db.rpc('rebuild_all_entity_summaries')
}
