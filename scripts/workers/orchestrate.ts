#!/usr/bin/env node
/**
 * Daily workflow orchestrator — coordinates all background processing stages.
 *
 * Stage execution order (each stage is independently recoverable):
 *   1. Ingest    — fetch and store all new LB listening events
 *   2. Reconcile — verify completeness, recover missing events
 *   3. Enrich    — process metadata jobs (MB, CAA, TheAudioDB)
 *   4. Health    — generate health report and write to DB
 *
 * A stage failure does NOT abort subsequent stages unless explicitly noted.
 * Ingestion and reconciliation failures ARE logged and surfaced.
 *
 * Usage: npx tsx scripts/workers/orchestrate.ts
 */

import { execFileSync } from 'child_process'
import path from 'path'
import { fileURLToPath } from 'url'

const __dir = path.dirname(fileURLToPath(import.meta.url))
const __root = path.resolve(__dir, '../..')
const tsxBin = path.join(__root, 'node_modules', '.bin', 'tsx')
const tsconfigWorkers = path.join(__root, 'tsconfig.workers.json')

interface StageResult {
  stage: string
  success: boolean
  durationMs: number
  error?: string
}

function runStage(name: string, script: string, extraArgs: string[] = []): StageResult {
  const start = Date.now()
  console.log(`\n${'─'.repeat(60)}`)
  console.log(`Stage: ${name}`)
  console.log(`${'─'.repeat(60)}`)

  try {
    execFileSync(
      tsxBin,
      ['--tsconfig', tsconfigWorkers, path.join(__dir, script), ...extraArgs],
      { stdio: 'inherit', env: { ...process.env } }
    )
    return { stage: name, success: true, durationMs: Date.now() - start }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    console.error(`\n✗ Stage "${name}" failed: ${error}`)
    return { stage: name, success: false, durationMs: Date.now() - start, error }
  }
}

async function main() {
  const workflowStart = Date.now()
  console.log('╔══════════════════════════════════════════════════════════╗')
  console.log('║          Tay Music DB — Daily Workflow                   ║')
  console.log('╚══════════════════════════════════════════════════════════╝')
  console.log(`Started: ${new Date().toISOString()}`)

  const results: StageResult[] = []

  // Stage 1: Ingest (critical — abort remaining if catastrophic failure)
  const ingestResult = runStage('Ingestion', 'ingest.ts')
  results.push(ingestResult)

  // Stage 2: Reconcile (critical — identifies completeness)
  const reconcileResult = runStage('Reconciliation', 'reconcile.ts', ['--mode=auto'])
  results.push(reconcileResult)

  // Stage 3: Enrich (non-critical — artwork/metadata can be retried)
  const enrichResult = runStage('Enrichment', 'enrich.ts', ['--max-jobs=200'])
  results.push(enrichResult)

  // ── Summary ───────────────────────────────────────────────────────────────
  const totalMs = Date.now() - workflowStart
  console.log('\n╔══════════════════════════════════════════════════════════╗')
  console.log('║                    Workflow Summary                      ║')
  console.log('╚══════════════════════════════════════════════════════════╝')

  for (const r of results) {
    const icon = r.success ? '✓' : '✗'
    const dur = (r.durationMs / 1000).toFixed(1)
    console.log(`  ${icon} ${r.stage.padEnd(20)} ${dur}s`)
    if (r.error) console.log(`    Error: ${r.error}`)
  }

  console.log(`\nTotal duration: ${(totalMs / 1000).toFixed(1)}s`)
  console.log(`Completed: ${new Date().toISOString()}`)

  const anyFailure = results.some(r => !r.success)
  const criticalFailure = !ingestResult.success && !reconcileResult.success

  if (criticalFailure) {
    console.error('\n✗ Both ingestion and reconciliation failed — data may be incomplete')
    process.exit(1)
  }
  if (anyFailure) {
    console.warn('\n⚠ Some stages failed — check logs above for details')
    process.exit(1)
  }

  console.log('\n✓ All stages completed successfully')
}

main().catch(err => {
  console.error('Orchestrator error:', err)
  process.exit(1)
})
