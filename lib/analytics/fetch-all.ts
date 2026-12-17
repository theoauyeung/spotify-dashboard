/**
 * PostgREST returns at most 1,000 rows per request, and long `.in()` lists
 * overflow the URL. Every engine query that can grow with listening history
 * goes through these helpers.
 */

const PAGE = 1000
const IN_CHUNK = 150 // ~150 UUIDs keeps the request URL well under 8 KB

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Query = any

/** Fetch every row: `build` must return a fresh, deterministically ordered query. */
export async function fetchAll<T>(build: () => Query): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < PAGE) return out
  }
}

/** Run `build(chunk)` for each chunk of ids, paginating each, and concatenate. */
export async function fetchIn<T>(ids: string[], build: (chunk: string[]) => Query): Promise<T[]> {
  const unique = [...new Set(ids.filter(Boolean))]
  const out: T[] = []
  for (let i = 0; i < unique.length; i += IN_CHUNK) {
    const chunk = unique.slice(i, i + IN_CHUNK)
    out.push(...await fetchAll<T>(() => build(chunk)))
  }
  return out
}
