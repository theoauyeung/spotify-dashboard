import { describe, it, expect } from 'vitest'
import { pickRecording, searchQuery, searchTitle, type SearchRecording } from '@/data/musicbrainz/history-match'

const rec = (id: string, title: string, artists: string[], album: string, extra: Partial<SearchRecording> = {}): SearchRecording => ({
  id, title, score: 90, releases: [{ title: album, 'release-group': { id: `rg-${album}` } }],
  'artist-credit': artists.map((name, i) => ({ name, joinphrase: i === 0 && artists.length > 1 ? ' feat. ' : '', artist: { id: name, name } })), ...extra,
})
const track = { title: 'Wings', artist: 'Lead', album: 'Sky' }

describe('pickRecording', () => {
  it('takes the recording on the same album over the top result', () => {
    const m = pickRecording(track, [rec('solo', 'Wings', ['Lead'], 'Hits', { score: 100 }), rec('right', 'Wings', ['Lead', 'Guest'], 'Sky (Deluxe Edition)')])
    expect(m).toMatchObject({ recordingMbid: 'right', releaseGroupMbid: 'rg-Sky (Deluxe Edition)' })
    expect(m?.credits.map(c => c.name)).toEqual(['Lead', 'Guest'])
  })
  it('without the album, accepts only an undisputed line-up', () => {
    const a = rec('a', 'Wings', ['Lead'], 'X'), b = rec('b', 'Wings', ['Lead'], 'Y'), c = rec('c', 'Wings', ['Lead', 'Guest'], 'Z')
    expect(pickRecording(track, [a, b])).toMatchObject({ recordingMbid: 'a', releaseGroupMbid: null })
    expect(pickRecording(track, [a, b, c])).toBeNull()
  })
  it('ignores other titles, other artists and instrumentals', () => {
    expect(pickRecording(track, [rec('1', 'Wings II', ['Lead'], 'Sky'), rec('2', 'Wings', ['Cover Band'], 'Sky'), rec('3', 'Wings', ['Lead'], 'Sky', { disambiguation: 'instrumental' })])).toBeNull()
  })
  it('searches without guests and version notes', () => {
    expect(searchTitle('Wings (feat. Guest) - 2014 Remaster')).toBe('Wings')
    expect(searchTitle('Wings - Sky Film: The Sequel')).toBe('Wings')
    expect(searchTitle('Wings - Live at the Hall')).toBe('Wings - Live at the Hall')
    expect(searchQuery({ ...track, title: 'Say "Hi"' })).toBe('recording:"Say \\"Hi\\"" AND artist:"Lead"')
  })
})
