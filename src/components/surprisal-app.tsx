"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { Textarea } from "@/components/ui/textarea"
import { WordChip } from "@/components/word-chip"
import { legendSampleScores, scoreBackground } from "@/lib/colors"
import { TOP_K } from "@/lib/limits"
import type { SurprisalResult } from "@/lib/types"

const SCORE_DEBOUNCE_MS = 450
const URL_SYNC_DEBOUNCE_MS = 300

function readTextFromUrl(): string | null {
  if (typeof window === "undefined") return null
  const params = new URLSearchParams(window.location.search)
  return params.get("text") ?? params.get("q")
}

function writeTextToUrl(value: string) {
  if (typeof window === "undefined") return
  const url = new URL(window.location.href)
  if (value) url.searchParams.set("text", value)
  else url.searchParams.delete("text")
  url.searchParams.delete("q")
  const next = `${url.pathname}${url.search}${url.hash}`
  try {
    window.history.replaceState(null, "", next)
  } catch {
    // Extremely long query strings can exceed browser URL limits.
  }
}

type UiState =
  | { status: "idle" }
  | { status: "loading"; detail: string }
  | { status: "error"; message: string }
  | { status: "ready"; result: SurprisalResult }

export function SurprisalApp() {
  const [text, setText] = useState("")
  const [urlReady, setUrlReady] = useState(false)
  const [ui, setUi] = useState<UiState>({ status: "idle" })
  const [modelReady, setModelReady] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  useEffect(() => {
    const fromUrl = readTextFromUrl()
    if (fromUrl !== null) setText(fromUrl)
    setUrlReady(true)
  }, [])

  useEffect(() => {
    if (!urlReady) return
    const timer = window.setTimeout(() => writeTextToUrl(text), URL_SYNC_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [text, urlReady])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const { warmupModel } = await import("@/lib/model")
        await warmupModel((message) => {
          if (!cancelled) setProgress(message)
        })
        if (!cancelled) {
          setModelReady(true)
          setProgress(null)
        }
      } catch {
        if (!cancelled) setProgress(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!urlReady) return

    const trimmed = text.trim()
    if (!trimmed) {
      requestIdRef.current += 1
      setUi({ status: "idle" })
      return
    }

    const requestId = ++requestIdRef.current
    setUi({
      status: "loading",
      detail: modelReady ? "Scoring…" : "Loading DistilGPT-2 in your browser…",
    })

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const { scoreSurprisal } = await import("@/lib/surprisal")
          const result = await scoreSurprisal(text, (message) => {
            if (requestIdRef.current === requestId) {
              setUi({ status: "loading", detail: message })
            }
          })
          if (requestIdRef.current !== requestId) return
          setModelReady(true)
          setProgress(null)
          setUi({ status: "ready", result })
        } catch (error) {
          if (requestIdRef.current !== requestId) return
          const message =
            error instanceof Error && error.message
              ? error.message
              : "Could not score text in this browser. Try again, or use a newer Chrome/Firefox/Safari."
          setUi({ status: "error", message })
        }
      })()
    }, SCORE_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [text, modelReady, urlReady])

  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0
  const statusLine =
    ui.status === "loading"
      ? ui.detail
      : progress
        ? progress
        : modelReady
          ? "scores as you type"
          : "first run downloads the model here"

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-5 pb-20 pt-10 sm:px-8 sm:pt-16">
      <header className="reveal">
        <p className="font-display text-4xl tracking-tight text-[var(--ink)] sm:text-5xl">
          Surprisal
        </p>
      </header>

      <section className="reveal-delay space-y-4">
        <Textarea
          id="source"
          aria-label="Text to score"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={5}
          placeholder="Type a sentence or short paragraph…"
          className="min-h-32 resize-y border-[var(--line)] bg-[var(--panel)]/80 px-4 py-3 text-base text-[var(--ink)] shadow-[0_1px_0_rgba(28,42,36,0.04)] placeholder:text-[var(--ink-faint)]"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[var(--ink-faint)]">{statusLine}</p>
          <p className="text-xs text-[var(--ink-faint)]">
            {wordCount} {wordCount === 1 ? "word" : "words"}
          </p>
        </div>
      </section>

      {ui.status === "error" ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--rust)]/30 bg-[var(--rust-soft)] px-4 py-3 text-sm text-[var(--rust)]"
        >
          {ui.message}
        </div>
      ) : null}

      {ui.status === "ready" ? (
        <ResultsPanel result={ui.result} />
      ) : ui.status === "loading" && text.trim() ? (
        <p className="text-sm text-[var(--ink-faint)]">{ui.detail}</p>
      ) : null}
    </div>
  )
}

function ResultsPanel({ result }: { result: SurprisalResult }) {
  const nodes: ReactNode[] = []
  let cursor = 0

  result.words.forEach((word, index) => {
    if (word.start > cursor) {
      nodes.push(
        <span key={`gap-${cursor}`}>{result.text.slice(cursor, word.start)}</span>,
      )
    }
    nodes.push(
      <WordChip key={`${word.start}-${word.text}`} word={word} index={index} />,
    )
    cursor = word.end
  })

  if (cursor < result.text.length) {
    nodes.push(<span key={`tail-${cursor}`}>{result.text.slice(cursor)}</span>)
  }

  return (
    <section className="reveal-late space-y-6 border-t border-[var(--line)] pt-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl text-[var(--ink)]">Color-coded reading</h2>
          <p className="mt-1 text-sm text-[var(--ink-soft)]">
            Hover a word for rank, model guesses, and synonyms.
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-4 text-center sm:text-right">
          <div>
            <dt className="text-xs uppercase tracking-wide text-[var(--ink-faint)]">
              Average
            </dt>
            <dd className="font-display text-2xl text-[var(--ink)]">
              {result.averageScore.toFixed(1)}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-[var(--ink-faint)]">
              Predictable
            </dt>
            <dd className="font-display text-2xl text-[var(--rust)]">
              {result.predictableCount}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-[var(--ink-faint)]">
              Surprising
            </dt>
            <dd className="font-display text-2xl text-[var(--teal-deep)]">
              {result.surprisingCount}
            </dd>
          </div>
        </dl>
      </div>

      <div
        className="rounded-xl border border-[var(--line)] bg-[var(--panel)]/90 p-5 text-xl leading-relaxed sm:p-7 sm:text-2xl"
        aria-label="Scored text"
      >
        {nodes}
      </div>

      <div className="space-y-2">
        <p className="text-xs uppercase tracking-wide text-[var(--ink-faint)]">Legend</p>
        <div className="flex h-3 overflow-hidden rounded-full">
          {legendSampleScores().map((score) => (
            <div
              key={score}
              className="flex-1"
              style={{ backgroundColor: scoreBackground(score) }}
            />
          ))}
        </div>
        <div className="flex justify-between text-xs text-[var(--ink-soft)]">
          <span>Expected (red · low score)</span>
          <span>Surprising (green · {TOP_K.toLocaleString()})</span>
        </div>
      </div>
    </section>
  )
}
