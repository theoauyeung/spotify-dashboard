/**
 * Estimated listening time for a set of listens.
 *
 * Duration per listen: listens.duration_ms (recovered at ingest from the
 * submission) first, otherwise tracks.duration_ms (MusicBrainz). Listens with
 * neither are filled in at the average known duration, so the estimate covers
 * every listen. `coverage` is the share of listens whose duration is known,
 * which lets the UI say how much of the figure is extrapolated.
 */
export interface DurationListen {
  duration_ms: number | null
  recording_mbid: string | null
}

export interface ListeningTimeEstimate {
  knownMs: number
  estimatedMs: number | null
  coverage: number // 0–1
}

export function estimateListeningTime(
  listens: DurationListen[],
  trackDurations: Record<string, number | null | undefined>,
): ListeningTimeEstimate {
  let knownMs = 0
  let known = 0
  for (const l of listens) {
    const d = (l.duration_ms && l.duration_ms > 0 ? l.duration_ms : null)
      ?? (l.recording_mbid ? trackDurations[l.recording_mbid] : null)
    if (d && d > 0) { knownMs += d; known++ }
  }
  if (known === 0) return { knownMs: 0, estimatedMs: null, coverage: 0 }
  const coverage = known / listens.length
  const estimatedMs = Math.round(knownMs + (knownMs / known) * (listens.length - known))
  return { knownMs, estimatedMs, coverage }
}
