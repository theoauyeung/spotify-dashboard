// Presentation-only title shortening. The canonical title is never changed in the
// database; the UI shows the short form and exposes the full one on hover.

// " - 2017 Remaster", " - Remastered 2009", " - From The Hunger Games: …", " - Bonus Track"
const DASH_SUFFIX = /\s+[-–—]\s+(?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?|from\s.+|bonus\s+track|deluxe(?:\s+edition)?|single\s+version|album\s+version|mono|stereo)\s*$/i

// "(feat. X)", "[with Y]", "(ft. Z & W)": the artist line already credits them
const FEATURE = /\s*[([](?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi

export function displayTitle(title: string): string {
  if (!title) return title
  let t = title
  for (let i = 0; i < 2; i++) t = t.replace(DASH_SUFFIX, '')
  t = t.replace(FEATURE, '').replace(/\s{2,}/g, ' ').trim()
  return t || title
}

/** The full title when it differs from the displayed one; undefined otherwise. */
export function fullTitleHint(title: string): string | undefined {
  return displayTitle(title) !== title ? title : undefined
}
