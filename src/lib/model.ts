import {
  AutoModelForCausalLM,
  AutoTokenizer,
  env,
} from "@huggingface/transformers"
import { MODEL_ID } from "@/lib/limits"

export {
  CONTEXT_STRIDE,
  MAX_CONTEXT,
  MODEL_ID,
  TOP_K,
} from "@/lib/limits"

// Prefer Hub downloads; enable browser cache only in a real browser.
env.allowLocalModels = false
const isBrowser = typeof window !== "undefined"
env.useBrowserCache = isBrowser

type ModelBundle = {
  tokenizer: Awaited<ReturnType<typeof AutoTokenizer.from_pretrained>>
  model: Awaited<ReturnType<typeof AutoModelForCausalLM.from_pretrained>>
}

type ProgressHandler = (message: string) => void

declare global {
  // eslint-disable-next-line no-var
  var __surprisalModelPromise: Promise<ModelBundle> | undefined
}

function progressMessage(info: {
  status?: string
  file?: string
  progress?: number
}): string | null {
  if (info.status === "progress" && info.file) {
    const pct =
      typeof info.progress === "number" ? ` ${Math.round(info.progress)}%` : ""
    return `Downloading ${info.file}${pct}`
  }
  if (info.status === "ready") return "Model ready"
  return null
}

export function getModelBundle(
  onProgress?: ProgressHandler,
): Promise<ModelBundle> {
  if (!globalThis.__surprisalModelPromise) {
    globalThis.__surprisalModelPromise = (async () => {
      onProgress?.("Downloading tokenizer…")
      const tokenizer = await AutoTokenizer.from_pretrained(MODEL_ID, {
        progress_callback: (info) => {
          const message = progressMessage(
            info as { status?: string; file?: string; progress?: number },
          )
          if (message) onProgress?.(message)
        },
      })
      onProgress?.("Downloading DistilGPT-2…")
      const model = await AutoModelForCausalLM.from_pretrained(MODEL_ID, {
        dtype: "q8",
        progress_callback: (info) => {
          const message = progressMessage(
            info as { status?: string; file?: string; progress?: number },
          )
          if (message) onProgress?.(message)
        },
      })
      onProgress?.("Model ready")
      return { tokenizer, model }
    })().catch((error) => {
      // Allow a later retry if the first load fails (e.g. offline).
      globalThis.__surprisalModelPromise = undefined
      throw error
    })
  }
  return globalThis.__surprisalModelPromise
}

export async function warmupModel(onProgress?: ProgressHandler): Promise<void> {
  await getModelBundle(onProgress)
}
