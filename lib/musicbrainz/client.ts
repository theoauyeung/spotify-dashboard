const MB_BASE = 'https://musicbrainz.org/ws/2'
const CAA_BASE = 'https://coverartarchive.org'
const UA = 'TheListeningArchive/0.1 (theoauyeung@gmail.com)'

// MusicBrainz requires 1 req/sec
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
  length?: number                               // ms
  'artist-credit'?: Array<{ artist: { id: string; name: string } }>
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

// Cover Art Archive — returns direct image URL or null
export async function fetchCoverArtUrl(releaseGroupMbid: string): Promise<string | null> {
  try {
    const res = await fetch(`${CAA_BASE}/release-group/${releaseGroupMbid}`, {
      headers: { 'User-Agent': UA },
      redirect: 'follow',
    })
    if (!res.ok) return null
    const data = await res.json() as { images?: Array<{ front?: boolean; image: string; thumbnails?: { 500?: string; 'small'?: string } }> }
    const front = data.images?.find(img => img.front) ?? data.images?.[0]
    // Prefer 500px thumbnail for performance; fall back to full image
    return front?.thumbnails?.['500'] ?? front?.thumbnails?.small ?? front?.image ?? null
  } catch {
    return null
  }
}

// Wikidata artist photo via Wikidata Q-ID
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
          P18?: Array<{ mainsnak: { datavalue?: { value: { value: string } } } }>
        }
      }>
    }
    const entity = data.entities[wikidataId]
    const fileNameRaw = entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value?.value
    if (!fileNameRaw) return null

    // Construct Wikimedia Commons URL from filename
    const fileName = fileNameRaw.replace(/ /g, '_')
    const md5 = await computeMd5Prefix(fileName)
    const url = `https://upload.wikimedia.org/wikipedia/commons/${md5[0]}/${md5.substring(0, 2)}/${fileName}`

    return { url, attribution: `Wikimedia Commons / ${wikidataId}` }
  } catch {
    return null
  }
}

// MD5 prefix computation for Wikimedia Commons URL structure
async function computeMd5Prefix(filename: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(filename)
  const hashBuffer = await crypto.subtle.digest('MD5', data)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('')
}
