import { createHash } from 'crypto'
import { normalizeImageUrl } from '../artwork/hosts'

const MB_BASE = 'https://musicbrainz.org/ws/2'
const CAA_BASE = 'https://coverartarchive.org'
const UA = 'TayMusicDB/0.1 (theoauyeung@gmail.com)'

const MB_DELAY_MS = 1100

export function mbDelay() {
  return new Promise(r => setTimeout(r, MB_DELAY_MS))
}

async function mbFetch<T>(path: string): Promise<T> {
  const res = await fetch(`${MB_BASE}${path}`, {
    headers: { 'User-Agent': UA, 'Accept': 'application/json' },
  })
  if (!res.ok) throw new Error(`MusicBrainz ${res.status}: ${path}`)
  return res.json() as Promise<T>
}

export interface MBRecording {
  id: string
  title: string
  length?: number
  'artist-credit'?: Array<{
    name?: string               // credited name (may differ from artist.name)
    joinphrase?: string
    artist: { id: string; name: string }
  }>
  releases?: Array<{
    id: string
    title: string
    'release-group'?: { id: string; 'primary-type'?: string; 'first-release-date'?: string }
  }>
}

export interface MBArtist {
  id: string
  name: string
  country?: string
  'life-span'?: { begin?: string }
  type?: string
  tags?: Array<{ name: string; count: number }>
  relations?: Array<{ type: string; url?: { resource: string } }>
}

export async function fetchRecording(mbid: string): Promise<MBRecording> {
  return mbFetch<MBRecording>(`/recording/${mbid}?inc=artist-credits+releases+release-groups&fmt=json`)
}

export async function fetchArtist(mbid: string): Promise<MBArtist> {
  return mbFetch<MBArtist>(`/artist/${mbid}?inc=tags+url-rels&fmt=json`)
}

export async function fetchCoverArtUrl(releaseGroupMbid: string): Promise<string | null> {
  try {
    const res = await fetch(`${CAA_BASE}/release-group/${releaseGroupMbid}`, {
      headers: { 'User-Agent': UA },
      redirect: 'follow',
    })
    if (!res.ok) return null
    const data = await res.json() as {
      images?: Array<{ front?: boolean; image: string; thumbnails?: { 500?: string; small?: string } }>
    }
    const front = data.images?.find(img => img.front) ?? data.images?.[0]
    return normalizeImageUrl(front?.thumbnails?.['500'] ?? front?.thumbnails?.small ?? front?.image)
  } catch {
    return null
  }
}

// Wikidata artist photo — P18 image property → Wikimedia Commons URL
// Uses Node.js crypto for MD5 (Web Crypto API does not support MD5)
export async function fetchArtistPhotoUrl(wikidataId: string): Promise<{ url: string; attribution: string } | null> {
  try {
    const res = await fetch(
      `https://www.wikidata.org/wiki/Special:EntityData/${wikidataId}.json`,
      { headers: { 'User-Agent': UA } }
    )
    if (!res.ok) return null
    const data = await res.json() as {
      entities: Record<string, {
        claims?: {
          P18?: Array<{ mainsnak: { datavalue?: { value: string | { value: string } } } }>
        }
      }>
    }
    const entity = data.entities[wikidataId]
    const raw = entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value
    if (!raw) return null

    // P18 value can be a plain string or an object with a value property
    const fileNameRaw = typeof raw === 'string' ? raw : (raw as { value: string }).value
    if (!fileNameRaw) return null

    const fileName = fileNameRaw.replace(/ /g, '_')
    // Wikimedia Commons uses MD5 hash of filename to construct the CDN path
    const md5 = createHash('md5').update(fileName).digest('hex')
    const url = `https://upload.wikimedia.org/wikipedia/commons/${md5[0]}/${md5.substring(0, 2)}/${encodeURIComponent(fileName)}`

    return { url, attribution: `Wikimedia Commons / ${wikidataId}` }
  } catch {
    return null
  }
}
