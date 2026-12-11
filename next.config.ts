import type { NextConfig } from "next"

/** Set automatically in GitHub Actions, or export locally: BASE_PATH=/surprisal */
const basePath = process.env.BASE_PATH?.replace(/\/$/, "") || ""

const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  basePath: basePath || undefined,
  assetPrefix: basePath || undefined,
  trailingSlash: true,
  // Static export is incompatible with cacheComponents / partialPrefetching.
  serverExternalPackages: [
    "@huggingface/transformers",
    "onnxruntime-node",
    "onnxruntime-web",
    "sharp",
  ],
  turbopack: {
    resolveAlias: {
      // Client bundle must not pull the Node ONNX binding.
      "onnxruntime-node": { browser: "./src/lib/empty-module.js" },
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
}

export default nextConfig
