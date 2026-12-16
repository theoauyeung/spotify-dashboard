import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  extractDeezerIdFromMB,
  isDeezerPlaceholder,
  scaleDeezerUrl,
} from '@/lib/enrichment/deezer'
import { scaleItunesUrl } from '@/lib/enrichment/itunes'
import { checkImageUrl } from '@/scripts/workers/enrich'

describe('extractDeezerIdFromMB', () => {
  it('extracts Deezer ID from streaming URL relation', () => {
    const rels = [
      { type: 'streaming music', url: { resource: 'https://www.deezer.com/artist/1350335' } },
      { type: 'social network', url: { resource: 'https://twitter.com/frankocean' } },
    ]
    expect(extractDeezerIdFromMB(rels)).toBe('1350335')
  })

  it('extracts ID 27 from deezer.com/artist/27', () => {
    const rels = [
      { type: 'streaming music', url: { resource: 'https://www.deezer.com/artist/27' } },
    ]
    expect(extractDeezerIdFromMB(rels)).toBe('27')
  })

  it('returns null when no Deezer relation exists', () => {
    const rels = [{ type: 'social network', url: { resource: 'https://twitter.com/artist' } }]
    expect(extractDeezerIdFromMB(rels)).toBeNull()
  })

  it('returns null for empty relations', () => {
    expect(extractDeezerIdFromMB([])).toBeNull()
  })
})

describe('isDeezerPlaceholder', () => {
  it('detects empty-hash placeholder (e-cdns-images host)', () => {
    expect(isDeezerPlaceholder(
      'https://e-cdns-images.dzcdn.net/images/artist//1000x1000-000000-80-0-0.jpg'
    )).toBe(true)
  })

  it('detects empty-hash placeholder (cdn-images host)', () => {
    expect(isDeezerPlaceholder(
      'https://cdn-images.dzcdn.net/images/artist//1000x1000-000000-80-0-0.jpg'
    )).toBe(true)
  })

  it('accepts real photo URL (e-cdns-images host)', () => {
    expect(isDeezerPlaceholder(
      'https://e-cdns-images.dzcdn.net/images/artist/abc123def456/1000x1000-000000-80-0-0.jpg'
    )).toBe(false)
  })

  it('accepts real photo URL (cdn-images host)', () => {
    expect(isDeezerPlaceholder(
      'https://cdn-images.dzcdn.net/images/artist/882155c08dc31d6464d6d580083c968c/1000x1000-000000-80-0-0.jpg'
    )).toBe(false)
  })
})

describe('scaleDeezerUrl', () => {
  it('replaces size segment with 1000x1000', () => {
    const url = 'https://cdn-images.dzcdn.net/images/artist/abc/250x250-000000-80-0-0.jpg'
    expect(scaleDeezerUrl(url)).toContain('1000x1000')
  })

  it('replaces 56x56 suffix with 1000x1000', () => {
    const url = 'https://e-cdns-images.dzcdn.net/images/artist/abc123/56x56-000000-80-0-0.jpg'
    const result = scaleDeezerUrl(url)
    expect(result).toBe('https://e-cdns-images.dzcdn.net/images/artist/abc123/1000x1000-000000-80-0-0.jpg')
  })
})

describe('checkImageUrl', () => {
  let originalFetch: typeof globalThis.fetch

  beforeEach(() => {
    originalFetch = globalThis.fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it('returns "broken" when HEAD returns 404', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({ status: 404 } as Response)
    const result = await checkImageUrl('https://example.com/image.jpg')
    expect(result).toBe('broken')
  })
})

describe('itunes', () => {
  it('scaleItunesUrl replaces 100x100bb.jpg with 1000x1000bb.jpg', () => {
    const url = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/abc/front.jpg/100x100bb.jpg'
    expect(scaleItunesUrl(url)).toBe(
      'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/abc/front.jpg/1000x1000bb.jpg'
    )
  })

  it('scaleItunesUrl leaves a URL that already has 1000x1000 unchanged', () => {
    const url = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/abc/front.jpg/1000x1000bb.jpg'
    expect(scaleItunesUrl(url)).toBe(url)
  })
})
