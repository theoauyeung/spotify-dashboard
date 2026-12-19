import { fetchAll } from '@/data/database/fetch-all'
import { attributeListens, buildCatalogue, parseAttributionConfig, type AttributionConfig, type Catalogue, type CreditRow, type RecordingCredit } from './attribution'
import { buildIdentity, identifyListens, type Identity, type IdentityListen } from './identity'
import { getAnalyticsConfig } from '@/data/database/settings'

/** Select list for listens: adds Spotify's track and release artists from the raw payload. */
const INFO = 'raw_data->track_metadata->additional_info'
export const SPOTIFY_CREDIT_COLUMNS = `sp_names:${INFO}->artist_names, sp_ids:${INFO}->spotify_artist_ids, sp_release:${INFO}->release_artist_names`

export const ATTRIBUTION_CONFIG_KEY = 'attribution.weights'

export interface Attribution {
  config: AttributionConfig
  catalogue: Catalogue
  identity: Identity
  /** The whole archive (without Spotify history rows), attributed and identified. */
  listens: Array<IdentityListen & { song_key: string }>
  credits: CreditRow[]
}

/**
 * The catalogue is built from the whole archive, not the period, so a track is
 * attributed the same way on the weekly, monthly and yearly pages. Spotify
 * history rows are left out: they carry no track-level credits to learn from.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadAttribution(db: any): Promise<Attribution> {
  const [raw, listens, credits] = await Promise.all([
    getAnalyticsConfig(ATTRIBUTION_CONFIG_KEY),
    fetchAll<IdentityListen>(() => db.from('listens')
      .select(`id, listened_at, track_name, artist_name, artist_mbid, recording_mbid, album_name, release_group_mbid, ${SPOTIFY_CREDIT_COLUMNS}`)
      .neq('source', 'spotify_history')
      .order('listened_at', { ascending: true }).order('id', { ascending: true })),
    fetchAll<RecordingCredit>(() => db.from('artist_credits')
      .select('entity_mbid, artist_mbid, credited_name, join_phrase, position')
      .eq('entity_type', 'recording').order('entity_mbid').order('position').order('id')),
  ])
  const config = parseAttributionConfig(raw)
  const catalogue = buildCatalogue(listens, credits)
  const artists = attributeListens(listens, catalogue, config)
  const identity = buildIdentity(listens, artists)
  return { config, catalogue, identity, listens: identifyListens(listens, artists, identity), credits: artists }
}
