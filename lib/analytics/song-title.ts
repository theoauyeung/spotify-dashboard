import { normName } from './attribution'

/** Title without its guest list; version notes ("Live at …", "2006 Remaster") are kept. */
export function songTitle(title: string): string {
  const bare = title
    .replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring)\s[^)\]]*[)\]]/gi, '')
    .replace(/\s(?:feat\.?|ft\.?|featuring)\s.+$/i, '')
  return normName(bare) || normName(title)
}
