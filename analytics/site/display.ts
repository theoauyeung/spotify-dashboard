export function displayAlbumName(album: {
  display_name_override?: string | null
  spotify_release_name?: string | null
  mb_title?: string | null
  fallback?: string | null
}): string {
  return album.display_name_override
    ?? album.spotify_release_name
    ?? album.mb_title
    ?? album.fallback
    ?? 'Unknown Album'
}

export function displayArtistName(artist: {
  display_name_override?: string | null
  artist_name: string
}): string {
  return artist.display_name_override ?? artist.artist_name
}

export function displayTrackName(track: {
  display_name_override?: string | null
  track_name: string
}): string {
  return track.display_name_override ?? track.track_name
}
