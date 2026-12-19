import { describe, it, expect } from 'vitest'
import { estimateListenDurations, DEFAULT_TRACK_MS } from '@/analytics/site/listening-time'

const L = (id: string, at: string, duration_ms: number | null, recording_mbid: string | null = null) =>
  ({ id, listened_at: at, duration_ms, recording_mbid })

describe('estimateListenDurations', () => {
  it('uses the listen duration, then the track table', () => {
    const r = estimateListenDurations(
      [L('a', '2026-12-01T10:00:00Z', 180_000), L('b', '2026-12-01T11:00:00Z', null, 'rec')],
      { rec: 200_000 }, null,
    )
    expect(r.byId.get('a')).toMatchObject({ ms: 180_000, known: true, capped: false })
    expect(r.byId.get('b')).toMatchObject({ ms: 200_000, known: true })
    expect(r.totalMs).toBe(380_000)
    expect(r.coverage).toBe(1)
    expect(r.imputedMs).toBe(0)
  })

  it('imputes unknown durations at the average known duration', () => {
    const r = estimateListenDurations(
      [L('a', '2026-12-01T10:00:00Z', 240_000), L('b', '2026-12-01T11:00:00Z', null)],
      {}, null,
    )
    expect(r.byId.get('b')).toMatchObject({ ms: 240_000, known: false })
    expect(r.coverage).toBe(0.5)
    expect(r.imputedMs).toBe(240_000)
  })

  it('falls back to a default when nothing in the period is known', () => {
    const r = estimateListenDurations([L('a', '2026-12-01T10:00:00Z', null)], {}, null)
    expect(r.byId.get('a')!.ms).toBe(DEFAULT_TRACK_MS)
  })

  it('caps a listen at the time since the previous listen ended (timestamps mark playback end)', () => {
    // "You Lost Me There": full play ends 05:03:21, restart ends 05:03:32
    const r = estimateListenDurations(
      [L('full', '2026-12-15T05:03:21Z', 363_260), L('restart', '2026-12-15T05:03:32Z', 363_260)],
      {}, '2026-12-15T04:57:04Z',
    )
    expect(r.byId.get('full')).toMatchObject({ ms: 363_260, capped: false })
    expect(r.byId.get('restart')).toMatchObject({ ms: 11_000, capped: true })
    expect(r.cappedListens).toBe(1)
  })

  it('uses the listen before the period to cap the first listen', () => {
    const r = estimateListenDurations([L('a', '2026-12-01T00:01:00Z', 200_000)], {}, '2026-11-30T23:59:30Z')
    expect(r.byId.get('a')!.ms).toBe(90_000)
  })
})
