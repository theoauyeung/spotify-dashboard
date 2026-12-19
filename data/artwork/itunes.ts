/**
 * iTunes Search API album art provider.
 *
 * Terms: Apple iTunes Search API is free for personal/non-commercial use.
 * Always attribute Apple when displaying iTunes content.
 * Images served from mzstatic.com may change — use cache_policy = 'refresh_30d'.
 * Store URL references only, never cache image binaries.
 * iTunes does not provide artist photos — this module is album art only.
 *
 * API docs: https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/
 */

const UA = 'TayMusicDB/0.1 (https://tay-music-db.vercel.app)'

export type ItunesAlbumResult = {
  artworkUrl: string
  attribution: string
  itunesAlbumUrl: string
  collectionId: number
}

/** Scales an mzstatic.com artwork URL from 100×100 to 1000×1000. */
export function scaleItunesUrl(url: string): string {
  return url.replace('/100x100bb.jpg', '/1000x1000bb.jpg')
}

/**
 * Searches iTunes for an album by artist name + album title.
 * Identity: both artist name and collection name must match case-insensitively.
 * Returns null if the top result does not satisfy both conditions.
 */
export async function getItunesAlbumArt(
  artistName: string,
  albumTitle: string
): Promise<ItunesAlbumResult | null> {
  try {
    const term = encodeURIComponent(`${artistName} ${albumTitle}`)
    const url = `https://itunes.apple.com/search?term=${term}&entity=album&limit=5`
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) return null

    const data = await res.json() as {
      results?: Array<{
        collectionId: number
        collectionName: string
        artistName: string
        artworkUrl100?: string
        collectionViewUrl?: string
      }>
    }

    const results = data.results ?? []
    const match = results.find(r => {
      const artistMatch = r.artistName.toLowerCase().includes(artistName.toLowerCase())
      const albumMatch = r.collectionName.toLowerCase().includes(albumTitle.toLowerCase())
      return artistMatch && albumMatch
    })

    if (!match?.artworkUrl100) return null

    const collectionViewUrl = match.collectionViewUrl
    return {
      artworkUrl: scaleItunesUrl(match.artworkUrl100),
      attribution: `iTunes / Apple — ${collectionViewUrl ?? `https://music.apple.com/album/${match.collectionId}`}`,
      itunesAlbumUrl: collectionViewUrl ?? `https://music.apple.com/album/${match.collectionId}`,
      collectionId: match.collectionId,
    }
  } catch {
    return null
  }
}
