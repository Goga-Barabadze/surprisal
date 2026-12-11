import { TOP_K } from "@/lib/limits"

/** Map score 1–TOP_K → CSS color (low = expected red, high = surprising green). */
export function scoreToColor(score: number, _isFirst = false): string {
  const t = Math.min(1, Math.max(0, (score - 1) / (TOP_K - 1)))
  // red (~25) → amber → green (~150)
  const h = 25 + t * 125
  const s = 48 + t * 18
  const l = 40 + t * 4
  return `oklch(${l}% ${s / 200} ${h})`
}

export function scoreLabel(score: number, isFirst = false): string {
  if (isFirst) {
    if (score <= 5) return "Common sentence opener"
    if (score <= 20) return "Likely sentence opener"
    if (score < TOP_K) return "Unusual sentence opener"
    return `Surprising opener — outside top ${TOP_K} after a newline`
  }
  if (score <= 5) return "Almost certain"
  if (score <= 20) return "Highly predictable"
  if (score <= 100) return "Somewhat expected"
  if (score <= 500) return "Weakly predicted"
  if (score < TOP_K) return "Barely in the top list"
  return `Surprising — outside top ${TOP_K}`
}

export function scoreBackground(score: number, _isFirst = false): string {
  const t = Math.min(1, Math.max(0, (score - 1) / (TOP_K - 1)))
  const h = 25 + t * 125
  const s = 40 + t * 16
  const l = 90 - t * 6
  return `oklch(${l}% ${s / 280} ${h})`
}

/** Legend sample scores across the 1…TOP_K range. */
export function legendSampleScores(): number[] {
  return [1, 50, 150, 400, 750, TOP_K]
}
