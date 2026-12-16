#!/usr/bin/env node
/**
 * Reconciliation worker — compares ListenBrainz source against Supabase.
 *
 * Runs two reconciliation passes:
 *   1. Rolling 7-day window (daily) — fast, catches recent issues
 *   2. Full history from Dec 14 2026 (weekly) — comprehensive, catches historical gaps
 *
 * For each pass:
 *   - Fetches all LB canonical events in the window
 *   - Fetches all stored canonical events from DB
 *   - Computes missing events (in LB but not in DB)
 *   - Computes unexpected duplicates in DB
 *   - Recovers missing events by running ingestBatch
 *   - Writes reconciliation_reports row
 *   - Exits with code 1 if unrecovered missing events remain
 *
 * Usage: npx tsx scripts/workers/reconcile.ts [--mode=rolling|full|auto]
 *
 * Required environment variables: same as ingest.ts
 */

import { createWorkerClient, ingestBatch } from '../../lib/listenbrainz/ingest.js'
import { getCanonicalKey } from '../../lib/listenbrainz/canonicalize.js'
import type { LBListen } from '../../lib/listenbrainz/types.js'

// ─── Config ───────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!
const LB_USERNAME = process.env.LISTENBRAINZ_USERNAME!
const LB_TOKEN = process.env.LISTENBRAINZ_TOKEN!

const TRACKING_START_TS = 1797235200  // Dec 14 2026 00:00 UTC
const ROLLING_DAYS = 7
const MB_DELAY_MS = 1150
const LB_UA = 'TayMusicDB/0.1 (theoauyeung@gmail.com)'

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))
// auto: rolling on most days, full every Sunday
const MODE = (args['mode'] ?? 'auto') as 'rolling' | 'full' | 'auto'

// ─── LB fetch (all entries in window) ────────────────────────────────────────

function delay(ms: number) { return new Promise(r => setTimeout(r, ms)) }

async function fetchAllInWindow(minTs: number, maxTs: number): Promise<LBListen[]> {
  const all: LBListen[] = []
  let cursor = minTs

  while (cursor < maxTs) {
    await delay(MB_DELAY_MS)
    const params = new URLSearchParams({
      count: '1000', min_ts: String(cursor), max_ts: String(maxTs),
    })
    const res = await fetch(
      `https://api.listenbrainz.org/1/user/${LB_USERNAME}/listens?${params}`,
      { headers: { 'Authorization': `Token ${LB_TOKEN}`, 'User-Agent': LB_UA } }
    )
    if (!res.ok) break
    const data = await res.json() as { payload: { listens: LBListen[] } }
    const listens = data.payload.listens
    if (listens.length === 0) break
    all.push(...listens)
    if (listens.length < 1000) break
    cursor = Math.max(...listens.map(l => l.listened_at)) + 1
  }

  return all
}

// ─── Canonical key derivation from raw LB entry ───────────────────────────────

function lbCanonicalKey(listen: LBListen): string {
  const mm = listen.track_metadata.mbid_mapping ?? {}
  const recordingMbid = mm.recording_mbid ?? null
  return getCanonicalKey(listen.listened_at, recordingMbid, listen.track_metadata.track_name).key
}

// ─── Main reconciliation pass ─────────────────────────────────────────────────

type DB = ReturnType<typeof createWorkerClient>

async function runReconciliation(
  db: DB,
  windowStart: Date,
  windowEnd: Date,
  reportType: 'rolling_7d' | 'full_history'
): Promise<{ missing: number; recovered: number; duplicates: number }> {

  const startTs = Math.floor(windowStart.getTime() / 1000)
  const endTs = Math.floor(windowEnd.getTime() / 1000)

  console.log(`\nFetching LB entries: ${windowStart.toISOString()} → ${windowEnd.toISOString()}`)

  // ── LB side ───────────────────────────────────────────────────────────────
  const lbEntries = await fetchAllInWindow(startTs, endTs)
  console.log(`  LB raw entries: ${lbEntries.length}`)

  // Build canonical key set from LB (deduplicated)
  const lbCanonicalKeys = new Map<string, LBListen>()  // key → best entry
  for (const entry of lbEntries) {
    const key = lbCanonicalKey(entry)
    const existing = lbCanonicalKeys.get(key)
    if (!existing || lbCanonicalKey(entry) > lbCanonicalKey(existing)) {
      lbCanonicalKeys.set(key, entry)
    }
  }
  console.log(`  LB canonical events: ${lbCanonicalKeys.size}`)

  // ── DB side ───────────────────────────────────────────────────────────────
  const { data: dbListens } = await db
    .from('listens')
    .select('id, listened_at, recording_mbid, track_name, listenbrainz_id')
    .gte('listened_at', windowStart.toISOString())
    .lt('listened_at', windowEnd.toISOString())

  console.log(`  DB canonical events: ${dbListens?.length ?? 0}`)

  // Build canonical key set from DB
  const dbCanonicalKeys = new Set<string>()
  for (const row of dbListens ?? []) {
    const key = getCanonicalKey(
      Math.floor(new Date(row.listened_at).getTime() / 1000),
      row.recording_mbid ?? null,
      row.track_name
    ).key
    dbCanonicalKeys.add(key)
  }

  // ── Find missing events ───────────────────────────────────────────────────
  const missingEntries: LBListen[] = []
  for (const [key, entry] of lbCanonicalKeys) {
    if (!dbCanonicalKeys.has(key)) {
      missingEntries.push(entry)
    }
  }

  console.log(`  Missing from DB: ${missingEntries.length}`)

  // ── Detect duplicates in DB ───────────────────────────────────────────────
  const dbKeysSeen = new Set<string>()
  let duplicateCount = 0
  for (const row of dbListens ?? []) {
    const key = getCanonicalKey(
      Math.floor(new Date(row.listened_at).getTime() / 1000),
      row.recording_mbid ?? null,
      row.track_name
    ).key
    if (dbKeysSeen.has(key)) duplicateCount++
    dbKeysSeen.add(key)
  }
  if (duplicateCount > 0) console.warn(`  WARNING: ${duplicateCount} duplicate canonical events in DB`)

  // ── Recover missing events ────────────────────────────────────────────────
  let recoveredCount = 0
  if (missingEntries.length > 0) {
    // For each missing event, also fetch its pair (if any) so we can link raw entries
    console.log(`  Recovering ${missingEntries.length} missing events...`)
    const result = await ingestBatch(db, missingEntries)
    recoveredCount = result.canonicalEventsCreated
    console.log(`  Recovered: ${recoveredCount}`)
    if (result.errors.length > 0) {
      console.warn(`  Recovery warnings: ${result.errors.join(', ')}`)
    }
  }

  // ── Write reconciliation report ───────────────────────────────────────────
  await db.from('reconciliation_reports').upsert({
    report_date: new Date().toISOString().slice(0, 10),
    window_start: windowStart.toISOString(),
    window_end: windowEnd.toISOString(),
    report_type: reportType,
    lb_raw_count: lbEntries.length,
    lb_canonical_count: lbCanonicalKeys.size,
    db_raw_count: 0,  // would need lb_raw_entries count query
    db_canonical_count: dbListens?.length ?? 0,
    missing_count: missingEntries.length,
    duplicate_count: duplicateCount,
    recovered_count: recoveredCount,
    source_delay_count: 0,  // scrobbles not yet in LB — can't measure directly
    status: 'completed',
    details: {
      missing_events: missingEntries.slice(0, 20).map(e => ({
        listened_at: e.listened_at,
        track: e.track_metadata.track_name,
        artist: e.track_metadata.artist_name,
      })),
    },
  }, { onConflict: 'report_date,report_type' })

  return { missing: missingEntries.length, recovered: recoveredCount, duplicates: duplicateCount }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('=== Tay Music DB — Reconciliation Worker ===')
  console.log(`Started at: ${new Date().toISOString()}, mode: ${MODE}`)

  if (!SUPABASE_URL || !SERVICE_KEY || !LB_USERNAME || !LB_TOKEN) {
    console.error('Missing required environment variables')
    process.exit(1)
  }

  const db = createWorkerClient(SUPABASE_URL, SERVICE_KEY)
  const now = new Date()
  const dayOfWeek = now.getUTCDay()

  const runFull = MODE === 'full' || (MODE === 'auto' && dayOfWeek === 0)  // Sunday
  const runRolling = MODE === 'rolling' || MODE === 'auto'

  let totalMissing = 0
  let totalUnrecovered = 0

  if (runRolling) {
    const rollingStart = new Date(now.getTime() - ROLLING_DAYS * 24 * 60 * 60 * 1000)
    const r = await runReconciliation(db, rollingStart, now, 'rolling_7d')
    totalMissing += r.missing
    totalUnrecovered += r.missing - r.recovered
  }

  if (runFull) {
    console.log('\nRunning full-history reconciliation (since Dec 14 2026)...')
    const historyStart = new Date(TRACKING_START_TS * 1000)
    const r = await runReconciliation(db, historyStart, now, 'full_history')
    totalMissing += r.missing
    totalUnrecovered += r.missing - r.recovered
  }

  console.log(`\nReconciliation complete. Total missing: ${totalMissing}, Unrecovered: ${totalUnrecovered}`)

  // Exit with non-zero if unrecovered events remain (triggers GitHub Actions failure notification)
  if (totalUnrecovered > 0) {
    console.error(`${totalUnrecovered} events could not be recovered — manual investigation required`)
    process.exit(1)
  }
}

main().catch(err => {
  console.error('Unhandled error:', err)
  process.exit(1)
})
