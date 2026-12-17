import { describe, it, expect } from 'vitest'
import { estimateListeningTime } from '@/lib/analytics/listening-time'

describe('estimateListeningTime', () => {
  const tracks = { 'rec-a': 200_000 }

  it('prefers the duration recovered on the listen, falls back to the track table', () => {
    const r = estimateListeningTime(
      [{ duration_ms: 180_000, recording_mbid: 'rec-a' }, { duration_ms: null, recording_mbid: 'rec-a' }],
      tracks,
    )
    expect(r.knownMs).toBe(380_000)
    expect(r.coverage).toBe(1)
    expect(r.estimatedMs).toBe(380_000)
  })

  it('extrapolates uncovered listens at the average known duration and reports coverage', () => {
    const r = estimateListeningTime(
      [{ duration_ms: 240_000, recording_mbid: null }, { duration_ms: null, recording_mbid: 'missing' }],
      tracks,
    )
    expect(r.coverage).toBe(0.5)
    expect(r.estimatedMs).toBe(480_000)
  })

  it('returns null estimate when nothing is known', () => {
    const r = estimateListeningTime([{ duration_ms: null, recording_mbid: null }], {})
    expect(r.estimatedMs).toBeNull()
    expect(r.coverage).toBe(0)
  })

  it('ignores zero/negative durations', () => {
    const r = estimateListeningTime([{ duration_ms: 0, recording_mbid: null }], {})
    expect(r.coverage).toBe(0)
  })
})
