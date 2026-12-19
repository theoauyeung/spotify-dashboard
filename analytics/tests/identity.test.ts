import { describe, it, expect } from 'vitest'
import { buildIdentity, identifyListens, type IdentityListen } from '@/analytics/site/identity'
import { songTitle } from '@/analytics/site/song-title'
import type { CreditRow } from '@/analytics/site/attribution'

const listen = (id: string, track_name: string, artist_name: string, extra: Partial<IdentityListen> = {}): IdentityListen =>
  ({ id, track_name, artist_name, artist_mbid: null, recording_mbid: null, album_name: 'Album', release_group_mbid: null, ...extra })
const by = (id: string, key: string): CreditRow =>
  ({ listen_id: id, artist_key: key, artist_mbid: null, artist_name: key, role: 'primary', credit: 1, share: 1 })
const keys = (ls: IdentityListen[], credits: CreditRow[]) => identifyListens(ls, credits, buildIdentity(ls, credits)).map(l => l.song_key)

describe('songTitle', () => {
  it('ignores the guest list and case but keeps version notes', () => {
    expect(songTitle('Wings (feat. Ora & Sid)')).toBe(songTitle('WINGS'))
    expect(songTitle('Wings - Live at the Hall')).not.toBe(songTitle('Wings'))
    expect(songTitle('Wings - 2006 Remaster')).not.toBe(songTitle('Wings'))
  })
})

describe('song identity', () => {
  it('joins unmatched plays to the matched recording', () => {
    expect(keys([listen('a', 'Wings', 'Lead', { recording_mbid: 'r1' }), listen('b', 'Wings (feat. Guest)', 'Lead, Guest')], [by('a', 'L'), by('b', 'L')])).toEqual(['r1', 'r1'])
  })
  it('joins plays that were never matched, however the artists are written', () => {
    expect(new Set(keys([listen('a', 'Wings', 'Lead'), listen('b', 'Wings', 'Lead, Guest')], [by('a', 'L'), by('b', 'L')])).size).toBe(1)
  })
  it('keeps different artists and different recordings apart', () => {
    expect(new Set(keys([listen('a', 'Wings', 'Lead'), listen('b', 'Wings', 'Other')], [by('a', 'L'), by('b', 'O')])).size).toBe(2)
    expect(keys([listen('a', 'Wings', 'Lead', { recording_mbid: 'r1' }), listen('b', 'Wings', 'Lead', { recording_mbid: 'r2' })], [by('a', 'L'), by('b', 'L')])).toEqual(['r1', 'r2'])
  })
  it('a history play joins the archive’s recording, not its own searched one', () => {
    const known = [listen('a', 'Wings', 'Lead', { recording_mbid: 'r1' })]
    const identity = buildIdentity(known, [by('a', 'L')])
    const [h] = identifyListens([listen('h', 'Wings', 'Lead', { recording_mbid: 'r9', source: 'spotify_history' })], [by('h', 'L')], identity)
    expect(h.song_key).toBe('r1')
  })
  it('fills a missing release group only from the same artist’s album', () => {
    const ls = [listen('a', 'X', 'Lead', { release_group_mbid: 'g' }), listen('b', 'Y', 'Lead'), listen('c', 'Z', 'Other')]
    const credits = [by('a', 'L'), by('b', 'L'), by('c', 'O')]
    expect(identifyListens(ls, credits, buildIdentity(ls, credits)).map(l => l.release_group_mbid)).toEqual(['g', 'g', null])
  })
})
