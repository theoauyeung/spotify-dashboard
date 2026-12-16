import { describe, it, expect } from 'vitest'

// Pure logic extracted from getColdStartStatus — test threshold rules in isolation
// without any DB calls.

interface ColdStartInputs {
  daysOfHistory: number
  spotifyHistoryMonths: number
  avgWeeklyListens: number
  newInRotationDays: number
  backInRotationDays: number
  erasDays: number
  erasMinWeeklyListens: number
  spotifyMinMonths: number
}

function evaluateColdStart(inputs: ColdStartInputs) {
  const {
    daysOfHistory, spotifyHistoryMonths, avgWeeklyListens,
    newInRotationDays, backInRotationDays, erasDays,
    erasMinWeeklyListens, spotifyMinMonths,
  } = inputs
  const spotifyUnlocks = spotifyHistoryMonths >= spotifyMinMonths
  return {
    newInRotation: spotifyUnlocks || daysOfHistory >= newInRotationDays,
    backInRotation: spotifyUnlocks || daysOfHistory >= backInRotationDays,
    musicalEras: spotifyUnlocks || (daysOfHistory >= erasDays && avgWeeklyListens >= erasMinWeeklyListens),
  }
}

const defaults: ColdStartInputs = {
  daysOfHistory: 0,
  spotifyHistoryMonths: 0,
  avgWeeklyListens: 0,
  newInRotationDays: 45,
  backInRotationDays: 60,
  erasDays: 90,
  erasMinWeeklyListens: 20,
  spotifyMinMonths: 3,
}

describe('cold-start thresholds', () => {
  it('all locked when no data', () => {
    const result = evaluateColdStart(defaults)
    expect(result.newInRotation).toBe(false)
    expect(result.backInRotation).toBe(false)
    expect(result.musicalEras).toBe(false)
  })

  it('new in rotation unlocks at exactly 45 days', () => {
    expect(evaluateColdStart({ ...defaults, daysOfHistory: 44 }).newInRotation).toBe(false)
    expect(evaluateColdStart({ ...defaults, daysOfHistory: 45 }).newInRotation).toBe(true)
  })

  it('back in rotation unlocks at exactly 60 days', () => {
    expect(evaluateColdStart({ ...defaults, daysOfHistory: 59 }).backInRotation).toBe(false)
    expect(evaluateColdStart({ ...defaults, daysOfHistory: 60 }).backInRotation).toBe(true)
  })

  it('musical eras requires days AND weekly listens', () => {
    // Days met but volume low
    expect(evaluateColdStart({ ...defaults, daysOfHistory: 90, avgWeeklyListens: 15 }).musicalEras).toBe(false)
    // Volume met but days low
    expect(evaluateColdStart({ ...defaults, daysOfHistory: 89, avgWeeklyListens: 25 }).musicalEras).toBe(false)
    // Both met
    expect(evaluateColdStart({ ...defaults, daysOfHistory: 90, avgWeeklyListens: 20 }).musicalEras).toBe(true)
  })

  it('spotify history spanning 3+ months unlocks all features regardless of LB days', () => {
    const result = evaluateColdStart({ ...defaults, daysOfHistory: 0, spotifyHistoryMonths: 3 })
    expect(result.newInRotation).toBe(true)
    expect(result.backInRotation).toBe(true)
    expect(result.musicalEras).toBe(true)
  })

  it('spotify history of only 2.9 months does not unlock', () => {
    const result = evaluateColdStart({ ...defaults, daysOfHistory: 0, spotifyHistoryMonths: 2.9 })
    expect(result.newInRotation).toBe(false)
    expect(result.backInRotation).toBe(false)
  })
})
