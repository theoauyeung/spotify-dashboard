/**
 * Deezer artist photo provider.
 *
 * Terms of use: Deezer API is free for non-commercial applications.
 * Display content with attribution linking to the Deezer artist page.
 * Store URL references only — do not cache image binaries.
 * MB-verified matches: permanent cache. Name-matched: refresh every 30 days.
 *
 * API docs: https://developers.deezer.com/api/artist
 */

const DEEZER_BASE = 'https://api.deezer.com'
const UA = 'TayMusicDB/0.1 (https://tay-music-db.vercel.app)'

export type MBRelation = { type: string; url?: { resource: string } }

export type DeezerArtistResult = {
  deezerId: string
  photoUrl: string
  attribution: string
  deezerArtistUrl: string
  confidence: 'verified' | 'name-match'
}

/** Detects the Deezer placeholder used for artists with no uploaded photo. */
export function isDeezerPlaceholder(url: string): boolean {
  return url.includes('/images/artist//')
}

/** Scales a Deezer CDN URL to the target size (default 1000×1000). */
export function scaleDeezerUrl(url: string, size = '1000x1000'): string {
  return url.replace(/\d+x\d+-[^/]+\.jpg$/, `${size}-000000-80-0-0.jpg`)
}

/** Extracts the Deezer artist numeric ID from MusicBrainz URL relations. */
export function extractDeezerIdFromMB(relations: MBRelation[]): string | null {
  const rel = relations.find(r => r.url?.resource.includes('deezer.com/artist/'))
  if (!rel?.url?.resource) return null
  const id = rel.url.resource.split('/artist/')[1]?.split('/')[0]
  return id ?? null
}

/** Fetches a Deezer artist photo by their numeric Deezer ID (identity already confirmed). */
export async function fetchDeezerArtistPhoto(
  deezerId: string,
  confidence: 'verified' | 'name-match'
): Promise<DeezerArtistResult | null> {
  try {
    const res = await fetch(`${DEEZER_BASE}/artist/${deezerId}`, {
      headers: { 'User-Agent': UA },
    })
    if (!res.ok) return null
    const data = await res.json() as {
      id: number; name: string
      picture_xl?: string; picture_big?: string
    }
    const rawUrl = data.picture_xl ?? data.picture_big
    if (!rawUrl || isDeezerPlaceholder(rawUrl)) return null
    const photoUrl = scaleDeezerUrl(rawUrl)
    return {
      deezerId,
      photoUrl,
      attribution: `Deezer / artist/${deezerId}`,
      deezerArtistUrl: `https://www.deezer.com/artist/${deezerId}`,
      confidence,
    }
  } catch { return null }
}

/**
 * Searches Deezer by artist name and returns the best match, or null if none
 * can be verified. Rejects placeholder images and ambiguous results.
 *
 * Identity verification: exact name match (case-insensitive) + non-placeholder photo.
 * Does NOT rely on fan count alone — also requires a real photo to be present.
 */
export async function findDeezerArtistByName(
  artistName: string
): Promise<DeezerArtistResult | null> {
  try {
    const url = `${DEEZER_BASE}/search/artist?q=${encodeURIComponent(artistName)}&limit=5`
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) return null
    const data = await res.json() as {
      data?: Array<{ id: number; name: string; picture_xl?: string; nb_album?: number }>
    }
    if (!data.data?.length) return null

    // Require exact name match (case-insensitive)
    const exact = data.data.find(a => a.name.toLowerCase() === artistName.toLowerCase())
    if (!exact) return null

    const rawUrl = exact.picture_xl
    if (!rawUrl || isDeezerPlaceholder(rawUrl)) return null

    const photoUrl = scaleDeezerUrl(rawUrl)
    const deezerId = String(exact.id)
    return {
      deezerId,
      photoUrl,
      attribution: `Deezer / artist/${deezerId}`,
      deezerArtistUrl: `https://www.deezer.com/artist/${deezerId}`,
      confidence: 'name-match',
    }
  } catch { return null }
}

/**
 * Main entry point. Priority:
 *   1. Deezer lookup via MB URL relation (confidence = 'verified')
 *   2. Deezer name search with exact match (confidence = 'name-match')
 *   3. null — caller falls back to Wikidata or placeholder
 */
export async function getDeezerArtistPhoto(
  artistName: string,
  mbRelations: MBRelation[]
): Promise<DeezerArtistResult | null> {
  const deezerId = extractDeezerIdFromMB(mbRelations)
  if (deezerId) {
    const result = await fetchDeezerArtistPhoto(deezerId, 'verified')
    if (result) return result
  }
  return findDeezerArtistByName(artistName)
}
