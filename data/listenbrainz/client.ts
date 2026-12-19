import type { LBListensResponse, LBExportStatus } from './types'

const BASE_URL = 'https://api.listenbrainz.org'
const USERNAME = process.env.LISTENBRAINZ_USERNAME!
const TOKEN = process.env.LISTENBRAINZ_TOKEN!
const RATE_LIMIT_MS = 1100 // 1 req/sec + buffer

function headers() {
  return {
    'Authorization': `Token ${TOKEN}`,
    'User-Agent': 'TheListeningArchive/0.1 (https://tay-music-db.vercel.app)',
  }
}

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { ...headers(), ...(options?.headers ?? {}) },
  })
  if (!res.ok) {
    throw new Error(`ListenBrainz API error ${res.status}: ${path}`)
  }
  return res.json() as Promise<T>
}

// Delay between paginated requests to respect 1 req/sec rate limit
export function delay(ms = RATE_LIMIT_MS) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// Fetch a page of listens. min_ts = only listens AFTER this UNIX timestamp.
export async function fetchListens(minTs?: number, count = 1000): Promise<LBListensResponse> {
  const params = new URLSearchParams({ count: String(count) })
  if (minTs !== undefined) params.set('min_ts', String(minTs))
  return apiFetch<LBListensResponse>(`/1/user/${USERNAME}/listens?${params}`)
}

// Trigger a data export and return export_id
export async function requestExport(startTime?: number): Promise<string> {
  const body: Record<string, number> = {}
  if (startTime !== undefined) body.start_time = startTime

  const res = await apiFetch<{ export_id: string }>('/1/export/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return res.export_id
}

export async function getExportStatus(exportId: string): Promise<LBExportStatus> {
  return apiFetch<LBExportStatus>(`/1/export/${exportId}`)
}

export async function downloadExport(exportId: string): Promise<ArrayBuffer> {
  const res = await fetch(`${BASE_URL}/1/export/${exportId}/download`, { headers: headers() })
  if (!res.ok) throw new Error(`Export download failed: ${res.status}`)
  return res.arrayBuffer()
}

// Poll export until completed or failed (max 30 minutes)
export async function pollExportUntilReady(exportId: string): Promise<LBExportStatus> {
  const maxAttempts = 180 // 180 × 10s = 30 min
  for (let i = 0; i < maxAttempts; i++) {
    const status = await getExportStatus(exportId)
    if (status.status === 'completed') return status
    if (status.status === 'failed') throw new Error(`Export ${exportId} failed`)
    await delay(10_000) // poll every 10 seconds
  }
  throw new Error(`Export ${exportId} did not complete within 30 minutes`)
}
