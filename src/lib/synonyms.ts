const SYNONYM_COUNT = 20
const cache = new Map<string, string[]>()
const inflight = new Map<string, Promise<string[]>>()

function normalizeLookup(word: string): string {
  return word
    .normalize("NFKC")
    .replace(/^[^a-zA-Z0-9']+|[^a-zA-Z0-9']+$/gu, "")
    .toLowerCase()
}

async function datamuse(pathQuery: string): Promise<string[]> {
  const res = await fetch(`https://api.datamuse.com/words?${pathQuery}`)
  if (!res.ok) return []
  const data = (await res.json()) as { word?: string }[]
  if (!Array.isArray(data)) return []
  return data
    .map((row) => row.word?.trim().toLowerCase())
    .filter((w): w is string => Boolean(w))
}

/**
 * Fetch up to 20 synonyms / near-synonyms for a word (Datamuse, cached).
 */
export async function fetchSynonyms(rawWord: string): Promise<string[]> {
  const key = normalizeLookup(rawWord)
  if (!key || key.length < 2) return []
  if (cache.has(key)) return cache.get(key)!

  const existing = inflight.get(key)
  if (existing) return existing

  const promise = (async () => {
    try {
      const syn = await datamuse(
        `rel_syn=${encodeURIComponent(key)}&max=${SYNONYM_COUNT}`,
      )
      const merged: string[] = []
      const seen = new Set<string>([key])

      for (const word of syn) {
        if (seen.has(word)) continue
        seen.add(word)
        merged.push(word)
        if (merged.length >= SYNONYM_COUNT) break
      }

      // Pad with meaning-like related words when strict synonyms are scarce.
      if (merged.length < 15) {
        const related = await datamuse(
          `ml=${encodeURIComponent(key)}&max=${SYNONYM_COUNT}`,
        )
        for (const word of related) {
          if (seen.has(word)) continue
          seen.add(word)
          merged.push(word)
          if (merged.length >= SYNONYM_COUNT) break
        }
      }

      cache.set(key, merged)
      return merged
    } catch {
      cache.set(key, [])
      return []
    } finally {
      inflight.delete(key)
    }
  })()

  inflight.set(key, promise)
  return promise
}
