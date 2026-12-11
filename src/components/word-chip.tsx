"use client"

import { useEffect, useId, useState } from "react"
import { scoreBackground, scoreLabel, scoreToColor } from "@/lib/colors"
import { TOP_K } from "@/lib/limits"
import { fetchSynonyms } from "@/lib/synonyms"
import type { ScoredWord } from "@/lib/types"

export function WordChip({
  word,
  index,
}: {
  word: ScoredWord
  index: number
}) {
  const tooltipId = useId()
  const [open, setOpen] = useState(false)
  const [synonyms, setSynonyms] = useState<string[] | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    void fetchSynonyms(word.text).then((list) => {
      if (cancelled) return
      setSynonyms(list)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [open, word.text])

  return (
    <span
      className="relative inline-block"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <button
        type="button"
        aria-describedby={open ? tooltipId : undefined}
        className="word-chip inline-block cursor-help rounded-md px-1 py-0.5 text-left transition-transform duration-300 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color-mix(in_oklab,var(--teal)_45%,transparent)]"
        style={{
          color: scoreToColor(word.score, word.isFirst),
          backgroundColor: scoreBackground(word.score, word.isFirst),
          animationDelay: `${Math.min(index, 24) * 35}ms`,
        }}
      >
        {word.text}
        <span className="ml-1 align-super font-sans text-[0.55em] font-medium opacity-70">
          {word.score}
        </span>
      </button>

      {open ? (
        <span
          id={tooltipId}
          role="tooltip"
          className="absolute bottom-[calc(100%+0.4rem)] left-1/2 z-30 w-64 -translate-x-1/2 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-3 text-left text-xs leading-relaxed text-[var(--ink)] shadow-[0_10px_30px_rgba(28,42,36,0.12)]"
        >
          <span className="block font-medium text-[var(--ink-soft)]">
            {[
              scoreLabel(word.score, word.isFirst),
              word.rank ? `Rank #${word.rank}` : `Outside top ${TOP_K}`,
            ].join(" · ")}
          </span>
          {word.topPredictions.length > 0 ? (
            <span className="mt-1 block text-[var(--ink-faint)]">
              Top guesses: {word.topPredictions.join(", ")}
            </span>
          ) : null}
          <span className="mt-2 block border-t border-[var(--line)] pt-2">
            <span className="font-medium text-[var(--ink-soft)]">Synonyms</span>
            <span className="mt-1 block text-[var(--ink)]">
              {loading && synonyms === null
                ? "Loading…"
                : synonyms && synonyms.length > 0
                  ? synonyms.join(", ")
                  : "No synonyms found"}
            </span>
          </span>
        </span>
      ) : null}
    </span>
  )
}
