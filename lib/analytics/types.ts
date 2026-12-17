export interface StatsOverview {
  totalListens: number
  estimatedMinutes: number | null
  estimatedHours: number | null
  durationCoverage: number            // 0–1, share of listens with a known track duration
  imputedMinutesShare: number         // 0–1, share of estimated minutes from imputed durations
  cappedListens: number               // listens shortened to the gap since the previous listen
  uniqueTracks: number
  uniqueArtists: number
  uniqueAlbums: number
  avgDailyListens: number
  avgDailyMinutes: number | null
  mostActiveDay: { date: string; listens: number }
  mostActiveHour: { hour: number; listens: number }
}

export interface TopArtist {
  artistMbid: string | null
  name: string
  listens: number
  estimatedMinutes: number | null
  sharePercent: number
  photoUrl: string | null
  rank: number
  rankChange: number | null
}

export interface TopTrack {
  recordingMbid: string | null
  trackName: string
  artistName: string
  artworkUrl: string | null
  listens: number
  estimatedMinutes: number | null
  rank: number
  rankChange: number | null
}

export interface TopAlbum {
  releaseGroupMbid: string | null
  albumName: string
  artistName: string
  artworkUrl: string | null
  listens: number
  estimatedMinutes: number | null
  uniqueTracks: number
  rank: number
  rankChange: number | null
}

export interface TemporalStats {
  byHour: number[]                    // length 24
  byDayOfWeek: number[]               // length 7, Mon=0
  byDate: Array<{ date: string; listens: number }>
  heatmap: number[][]                 // [7][24]
  cumulative: Array<{ date: string; listens: number }>
}

export interface DiscoveryStats {
  newArtists: number
  newTracks: number
  newAlbums: number
  newVsReturning: { new: number; returning: number }
}

export interface DiversityStats {
  top5SharePercent: number
  top10SharePercent: number
  shannonEntropy: number
  effectiveArtistCount: number
}

export interface PersonalRecords {
  mostListensInADay: { date: string; listens: number }
  mostRepeatedTrack: { trackName: string; artistName: string; listens: number } | null
  longestStreak: { days: number; start: string; end: string } | null
}

export interface PeriodComparison {
  previousPeriod: { start: string; end: string; isPartialComparison: boolean }
  listensDelta: number
  listensDeltaPercent: number
  minutesDelta: number | null
  minutesDeltaPercent: number | null
  newTopArtist: string | null
}

export interface StatsResponse {
  period: {
    start: string
    end: string
    type: 'year' | 'month' | 'week' | 'range'
    isPartial: boolean
    trackingStartDate: string | null
  }
  overview: StatsOverview
  topArtists: TopArtist[]
  topTracks: TopTrack[]
  topAlbums: TopAlbum[]
  /** Default orderings: artists and albums by minutes, tracks by plays. */
  rankings: {
    artists: { minutes: TopArtist[]; plays: TopArtist[] }
    tracks: { plays: TopTrack[]; minutes: TopTrack[] }
    albums: { minutes: TopAlbum[]; plays: TopAlbum[] }
  }
  temporal: TemporalStats
  discovery: DiscoveryStats
  diversity: DiversityStats
  records: PersonalRecords
  comparison: PeriodComparison | null
}

export interface StatsOptions {
  topN?: number
  timezone?: string
  includeComparison?: boolean
}
