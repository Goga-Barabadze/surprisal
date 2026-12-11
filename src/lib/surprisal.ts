import { Tensor, topk } from "@huggingface/transformers"
import {
  CONTEXT_STRIDE,
  MAX_CONTEXT,
  getModelBundle,
  MODEL_ID,
  TOP_K,
} from "@/lib/model"
import type { ScoredWord, SurprisalResult } from "@/lib/types"
import { validateInput } from "@/lib/validate"

export { validateInput }

export type { ScoredWord, SurprisalResult }

/** Document / sentence boundary used as left context for the first word. */
export const SENTENCE_START_PREFIX = "\n"

export type TextPiece =
  | { kind: "word"; text: string; start: number; end: number }
  | { kind: "gap"; text: string; start: number; end: number }

type PredBundle = { topIds: number[]; predictions: string[] }

function normalizePrediction(raw: string): string {
  return raw.replace(/^[Ġ▁\s]+/u, "").replace(/\s+/gu, " ").trim().toLowerCase()
}

function normalizeWord(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/^[^a-zA-Z0-9']+|[^a-zA-Z0-9']+$/gu, "")
    .toLowerCase()
}

export function splitText(text: string): TextPiece[] {
  const pieces: TextPiece[] = []
  const re = /\S+/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      pieces.push({
        kind: "gap",
        text: text.slice(last, match.index),
        start: last,
        end: match.index,
      })
    }
    pieces.push({
      kind: "word",
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    })
    last = match.index + match[0].length
  }
  if (last < text.length) {
    pieces.push({
      kind: "gap",
      text: text.slice(last),
      start: last,
      end: text.length,
    })
  }
  return pieces
}

function isSpecialTokenText(raw: string): boolean {
  const t = raw.toLowerCase()
  return t.includes("endoftext") || /<\|[^|]*\|>/.test(raw)
}

/** True when a decoded model piece is a plausible match for the surface word. */
function tokenMatchesWord(decodedToken: string, word: string): boolean {
  if (isSpecialTokenText(decodedToken)) return false
  const target = normalizeWord(word)
  const pred = normalizePrediction(decodedToken)
  if (!target || !pred) return false
  if (pred === target) return true
  // Allow BPE stems only for alphabetic words (avoid "0" matching "0:5959" loosely).
  if (!/^[a-z]+(?:'[a-z]+)?$/i.test(target)) {
    return pred === target
  }
  if (pred.length >= 3 && target.startsWith(pred)) return true
  if (target.length >= 3 && pred.startsWith(target)) return true
  return false
}

function findDecodedRank(predictions: string[], actual: string): number | null {
  for (let i = 0; i < predictions.length; i++) {
    if (tokenMatchesWord(predictions[i] ?? "", actual)) return i + 1
  }
  return null
}

/**
 * Rank only if the actual next token id is in top-k AND that token decodes to
 * something that matches the displayed word. Prevents false "rank 1" when
 * alignment drifts onto <|endoftext|> or another unrelated BPE id.
 */
function findTrustedTokenRank(
  topIds: number[],
  predictions: string[],
  actualTokenId: number | undefined,
  word: string,
): number | null {
  if (actualTokenId === undefined) return null
  const index = topIds.indexOf(actualTokenId)
  if (index === -1) return null
  const decoded = predictions[index] ?? ""
  if (!tokenMatchesWord(decoded, word)) return null
  return index + 1
}

function resolveWordRank(
  topIds: number[],
  predictions: string[],
  actualTokenId: number | undefined,
  word: string,
): number | null {
  const tokenRank = findTrustedTokenRank(topIds, predictions, actualTokenId, word)
  const decodedRank = findDecodedRank(predictions, word)
  if (tokenRank !== null && decodedRank !== null) {
    return Math.min(tokenRank, decodedRank)
  }
  return tokenRank ?? decodedRank
}

/**
 * Find where a whitespace word begins in the full token id sequence.
 * Prefer an exact subsequence match near the encode(prefix) estimate so
 * punctuation/number spans don't drift onto unrelated ids (e.g. eos).
 */
function locateWordTokenIndex(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tokenizer: any,
  text: string,
  word: Extract<TextPiece, { kind: "word" }>,
  fullIds: number[],
): number | null {
  const prefix = text.slice(0, word.start).replace(/\s+$/u, "")
  const approx = prefix.length === 0 ? 0 : tokenizer.encode(prefix).length
  if (approx <= 0 || approx >= fullIds.length) return null

  const prevChar = word.start > 0 ? text[word.start - 1] : ""
  const leadingSpace = prevChar !== undefined && /\s/u.test(prevChar)
  const wordIds: number[] = tokenizer.encode(
    `${leadingSpace ? " " : ""}${word.text}`,
  )
  if (wordIds.length === 0) return approx

  const window = 8
  const from = Math.max(0, approx - window)
  const to = Math.min(fullIds.length - wordIds.length, approx + window)
  for (let start = from; start <= to; start++) {
    let ok = true
    for (let j = 0; j < wordIds.length; j++) {
      if (fullIds[start + j] !== wordIds[j]) {
        ok = false
        break
      }
    }
    if (ok) return start
  }

  // Fall back to approx only if that token plausibly belongs to this word.
  const approxDecoded = tokenizer.decode([fullIds[approx]!])
  if (tokenMatchesWord(approxDecoded, word.text)) return approx
  return null
}

async function topPredictionsFromLogits(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  logitsRow: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tokenizer: any,
): Promise<PredBundle> {
  const [, indices] = await topk(logitsRow, TOP_K)
  const topIds: number[] = []
  const predictions: string[] = []
  for (let r = 0; r < TOP_K; r++) {
    const id = Number(indices.data[r])
    topIds.push(id)
    predictions.push(tokenizer.decode([id]))
  }
  return { topIds, predictions }
}

function toScoredWord(
  word: Extract<TextPiece, { kind: "word" }>,
  rank: number | null,
  predictions: string[],
  isFirst: boolean,
): ScoredWord {
  const inTopK = rank !== null
  return {
    text: word.text,
    start: word.start,
    end: word.end,
    score: inTopK ? rank : TOP_K,
    rank,
    inTopK,
    isFirst,
    topPredictions: predictions
      .map((p) => normalizePrediction(p))
      .filter((p) => p.length > 0 && !isSpecialTokenText(p))
      .slice(0, 8),
  }
}

async function forwardTokenIds(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: any,
  ids: number[],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  if (ids.length === 0) {
    throw new Error("Cannot run the model on an empty token window.")
  }
  if (ids.length > MAX_CONTEXT) {
    throw new Error(
      `Context window too long (${ids.length} > ${MAX_CONTEXT} tokens).`,
    )
  }
  const input_ids = new Tensor(
    "int64",
    BigInt64Array.from(ids.map((id) => BigInt(id))),
    [1, ids.length],
  )
  const attention_mask = new Tensor(
    "int64",
    BigInt64Array.from({ length: ids.length }, () => BigInt(1)),
    [1, ids.length],
  )
  return model({ input_ids, attention_mask })
}

/**
 * Build next-token top-k predictions for every token index that needs scoring.
 * Short texts: one forward pass. Long texts: overlapping 1024-token windows so
 * we never exceed DistilGPT-2 position embeddings.
 */
async function collectPredictionsByTokenIndex(
  fullIds: number[],
  neededIndices: Set<number>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tokenizer: any,
  onProgress?: (message: string) => void,
): Promise<Map<number, PredBundle>> {
  const predAtToken = new Map<number, PredBundle>()
  if (neededIndices.size === 0) return predAtToken

  const maxNeeded = Math.max(...neededIndices)
  if (maxNeeded >= fullIds.length) {
    throw new Error("Token alignment failed while scoring.")
  }

  if (fullIds.length <= MAX_CONTEXT) {
    onProgress?.("Scoring…")
    const outputs = await forwardTokenIds(model, fullIds)
    for (const pos of neededIndices) {
      const logitIndex = pos - 1
      if (logitIndex < 0 || logitIndex >= fullIds.length) continue
      const row = outputs.logits.slice(null, logitIndex, null).squeeze(0).squeeze(0)
      predAtToken.set(pos, await topPredictionsFromLogits(row, tokenizer))
    }
    return predAtToken
  }

  onProgress?.("Long text — scoring in 1024-token windows…")
  let prevEnd = 0
  for (let begin = 0; begin < fullIds.length; begin += CONTEXT_STRIDE) {
    const end = Math.min(begin + MAX_CONTEXT, fullIds.length)
    const window = fullIds.slice(begin, end)
    const outputs = await forwardTokenIds(model, window)

    // Only fill positions not yet scored (keeps the longer left context from earlier windows).
    for (let pos = Math.max(prevEnd, begin + 1); pos <= end; pos++) {
      if (pos >= fullIds.length) break
      if (!neededIndices.has(pos) || predAtToken.has(pos)) continue
      const logitAbs = pos - 1
      if (logitAbs < begin || logitAbs >= end) continue
      const logitIndex = logitAbs - begin
      const row = outputs.logits.slice(null, logitIndex, null).squeeze(0).squeeze(0)
      predAtToken.set(pos, await topPredictionsFromLogits(row, tokenizer))
    }

    prevEnd = end
    if (end >= fullIds.length) break
  }

  return predAtToken
}

export async function scoreSurprisal(
  text: string,
  onProgress?: (message: string) => void,
): Promise<SurprisalResult> {
  const validationError = validateInput(text)
  if (validationError) {
    throw new Error(validationError)
  }

  const { tokenizer, model } = await getModelBundle(onProgress)
  const pieces = splitText(text)
  const wordPieces = pieces.filter(
    (p): p is Extract<TextPiece, { kind: "word" }> => p.kind === "word",
  )

  if (wordPieces.length === 0) {
    return {
      text,
      words: [],
      averageScore: 0,
      predictableCount: 0,
      surprisingCount: 0,
      model: MODEL_ID,
      topK: TOP_K,
    }
  }

  const inputs = await tokenizer(text)
  const fullIds = Array.from(
    inputs.input_ids.data as ArrayLike<bigint | number>,
    (v) => Number(v),
  )

  const scored: ScoredWord[] = []
  const neededIndices = new Set<number>()
  const wordMeta: {
    word: Extract<TextPiece, { kind: "word" }>
    nextTokenIndex: number | null
    isFirst: boolean
  }[] = []

  for (let i = 0; i < wordPieces.length; i++) {
    const word = wordPieces[i]!
    if (i === 0) {
      wordMeta.push({ word, nextTokenIndex: null, isFirst: true })
      continue
    }

    const nextTokenIndex = locateWordTokenIndex(tokenizer, text, word, fullIds)
    if (nextTokenIndex === null) {
      wordMeta.push({ word, nextTokenIndex: null, isFirst: false })
      continue
    }
    neededIndices.add(nextTokenIndex)
    wordMeta.push({ word, nextTokenIndex, isFirst: false })
  }

  // First word: sentence-start prior (always short).
  const first = wordMeta[0]
  if (first?.isFirst) {
    const startInputs = await tokenizer(SENTENCE_START_PREFIX)
    const startOutputs = await model(startInputs)
    const startIds = Array.from(
      startInputs.input_ids.data as ArrayLike<bigint | number>,
      (v) => Number(v),
    )
    const startLogitIndex = startIds.length - 1
    const startRow = startOutputs.logits
      .slice(null, startLogitIndex, null)
      .squeeze(0)
      .squeeze(0)
    const { topIds, predictions } = await topPredictionsFromLogits(
      startRow,
      tokenizer,
    )
    scored.push(
      toScoredWord(
        first.word,
        resolveWordRank(topIds, predictions, fullIds[0], first.word.text),
        predictions,
        true,
      ),
    )
  }

  const predAtToken = await collectPredictionsByTokenIndex(
    fullIds,
    neededIndices,
    model,
    tokenizer,
    onProgress,
  )

  for (let i = 1; i < wordMeta.length; i++) {
    const meta = wordMeta[i]!
    if (meta.nextTokenIndex === null) {
      scored.push(toScoredWord(meta.word, null, [], false))
      continue
    }
    const pred = predAtToken.get(meta.nextTokenIndex)
    if (!pred) {
      scored.push(toScoredWord(meta.word, null, [], false))
      continue
    }
    scored.push(
      toScoredWord(
        meta.word,
        resolveWordRank(
          pred.topIds,
          pred.predictions,
          fullIds[meta.nextTokenIndex],
          meta.word.text,
        ),
        pred.predictions,
        false,
      ),
    )
  }

  const averageScore =
    scored.length === 0
      ? TOP_K
      : scored.reduce((sum, w) => sum + w.score, 0) / scored.length

  return {
    text,
    words: scored,
    averageScore,
    predictableCount: scored.filter((w) => w.score <= 20).length,
    surprisingCount: scored.filter((w) => w.score >= TOP_K * 0.8).length,
    model: MODEL_ID,
    topK: TOP_K,
  }
}
