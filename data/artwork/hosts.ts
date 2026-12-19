/**
 * Single source of truth for which image hosts the artwork catalog can produce.
 *
 * next.config.ts reads IMAGE_REMOTE_PATTERNS so the Next/Vercel image optimizer
 * accepts them. The <Artwork> component calls isOptimizableImageUrl and serves
 * any host missing from this list unoptimized, straight from its source. A new
 * provider therefore degrades to unoptimized images instead of broken ones.
 * Add its host here to get optimization back.
 */

type RemotePattern = { protocol: 'https'; hostname: string }

export const IMAGE_REMOTE_PATTERNS: RemotePattern[] = [
  // Cover Art Archive (redirects to *.archive.org)
  { protocol: 'https', hostname: 'coverartarchive.org' },
  { protocol: 'https', hostname: '**.archive.org' },
  // Wikimedia Commons (Wikidata artist photos)
  { protocol: 'https', hostname: 'upload.wikimedia.org' },
  { protocol: 'https', hostname: 'commons.wikimedia.org' },
  // Deezer artist photos
  { protocol: 'https', hostname: 'cdn-images.dzcdn.net' },
  { protocol: 'https', hostname: 'e-cdns-images.dzcdn.net' },
  // iTunes album artwork
  { protocol: 'https', hostname: '*.mzstatic.com' },
]

/** Upgrades http→https (CAA's JSON still returns http thumbnails) and rejects junk. */
export function normalizeImageUrl(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    if (u.protocol === 'http:') u.protocol = 'https:'
    if (u.protocol !== 'https:') return null
    return u.toString()
  } catch {
    return null
  }
}

function hostMatches(pattern: string, host: string): boolean {
  if (pattern.startsWith('**.')) return host.endsWith(pattern.slice(2))
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(1) // ".archive.org"
    return host.endsWith(suffix) && !host.slice(0, -suffix.length).includes('.')
  }
  return host === pattern
}

/** True when the Next image optimizer will accept this URL as-is. */
export function isOptimizableImageUrl(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return false
    return IMAGE_REMOTE_PATTERNS.some(p => hostMatches(p.hostname, u.hostname))
  } catch {
    return false
  }
}
