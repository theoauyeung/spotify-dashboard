/**
 * Estimated listening time.
 *
 * We never observe actual playback time for ListenBrainz listens, only that a
 * track was played and when playback ended (listened_at marks the END of
 * playback for Spotify-sourced listens; verified against the data on
 * 2026-12-17). The estimate per listen is:
 *
 *   1. its duration: listens.duration_ms (from the submission), else
 *      tracks.duration_ms (MusicBrainz), else the period's average known
 *      duration (imputed), else DEFAULT_TRACK_MS;
 *   2. capped at the time since the previous listen ended, because a track
 *      cannot have played longer than that. This catches skips and restarts.
 *
 * `coverage` is the share of listens with a known duration; `imputedMs` is
 * the part of the total that came from imputation.
 */

export const DEFAULT_TRACK_MS = 210_000

export interface DurationListen {
  id: string
  listened_at: string
  duration_ms: number | null
  recording_mbid: string | null
}

export interface ListenDuration { ms: number; known: boolean; capped: boolean }

export interface DurationEstimate {
  byId: Map<string, ListenDuration>
  totalMs: number
  imputedMs: number
  coverage: number       // 0–1, share of listens with a known duration
  cappedListens: number
}

export function estimateListenDurations(
  listens: DurationListen[],
  trackDurations: Record<string, number | null | undefined>,
  previousListenedAt: string | null,
): DurationEstimate {
  const sorted = [...listens].sort((a, b) => a.listened_at.localeCompare(b.listened_at))
  const knownOf = (l: DurationListen) => {
    const d = (l.duration_ms && l.duration_ms > 0 ? l.duration_ms : null)
      ?? (l.recording_mbid ? trackDurations[l.recording_mbid] : null)
    return d && d > 0 ? d : null
  }

  let knownSum = 0, knownCount = 0
  for (const l of sorted) { const d = knownOf(l); if (d) { knownSum += d; knownCount++ } }
  const fallback = knownCount > 0 ? Math.round(knownSum / knownCount) : DEFAULT_TRACK_MS

  const byId = new Map<string, ListenDuration>()
  let totalMs = 0, imputedMs = 0, cappedListens = 0
  let prev = previousListenedAt ? new Date(previousListenedAt).getTime() : null
  for (const l of sorted) {
    const known = knownOf(l)
    let ms = known ?? fallback
    const end = new Date(l.listened_at).getTime()
    let capped = false
    if (prev != null) {
      const gap = end - prev
      if (gap >= 0 && gap < ms) { ms = gap; capped = true; cappedListens++ }
    }
    prev = end
    byId.set(l.id, { ms, known: known != null, capped })
    totalMs += ms
    if (known == null) imputedMs += ms
  }

  return {
    byId,
    totalMs,
    imputedMs,
    coverage: sorted.length ? knownCount / sorted.length : 0,
    cappedListens,
  }
}
