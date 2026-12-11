export type ScoredWord = {
  text: string
  start: number
  end: number
  /** 1–TOP_K: lower means more predictable. TOP_K = not in the top list. */
  score: number
  /** 1-based rank in the top-K list, or null when not found. */
  rank: number | null
  inTopK: boolean
  /** True when scored against the sentence-start prior (newline context). */
  isFirst: boolean
  topPredictions: string[]
}

export type SurprisalResult = {
  text: string
  words: ScoredWord[]
  averageScore: number
  predictableCount: number
  surprisingCount: number
  model: string
  topK: number
}
