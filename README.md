# Surprisal

Rank any sentence by how predictable each word is, using a Hugging Face **DistilGPT-2** next-word model that runs **in your browser** (ONNX via Transformers.js).

## How scoring works

1. Each word starts at **1000** points.
2. The model predicts the next word from everything before it.
3. If the actual word appears in the **top 1000** predictions, its score becomes that **rank** (rank 7 → 7 points).
4. If it is outside the top 1000, it keeps **1000** (surprising).
5. The scored text is redrawn with a red → green color scale: red is expected, green is surprising.

The first word is scored against a sentence-start prior (conditioned on a newline), using the same top-1000 rank rule.

## Run locally

```bash
npm install
npm run dev -- -H 127.0.0.1 -p 4317
```

Open the printed local URL. The first visit downloads DistilGPT-2 (ONNX, q8) into the browser via `@huggingface/transformers`.

Prefill the editor with a query parameter:

```text
http://127.0.0.1:4317/?text=The%20cat%20sat%20on%20the%20mat.
```

`q` works as an alias for `text`. The address bar stays in sync as you type (very long texts may exceed browser URL limits).

Hover any scored word to see its rank, the model’s top guesses, and up to 20 synonyms (via the Datamuse API).

## Deploy to GitHub Pages (manual)

This app builds to a static `out/` folder (`output: "export"`). A workflow in `.github/workflows/deploy-pages.yml` publishes it.

1. Create a new GitHub repository (e.g. `surprisal`), public or private.
2. Add GitHub as a remote and push `main`:

```bash
git remote add github https://github.com/<your-user>/surprisal.git
git push -u github main
```

3. In the repo on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Open the **Actions** tab, open **Deploy to GitHub Pages**, and confirm the workflow ran (or re-run it).
5. Site URL (project Pages):

```text
https://<your-user>.github.io/surprisal/
```

Prefill example:

```text
https://<your-user>.github.io/surprisal/?text=Hello%20world
```

### Optional: custom domain / user site

- **User site** (`https://<user>.github.io/`): name the repo `<user>.github.io`, and in the workflow set `BASE_PATH` to empty (`BASE_PATH: ""`) so assets load from `/`.
- **Custom domain**: add a `CNAME` file under `public/` and configure DNS in GitHub Pages settings.

## Stack

- Next.js + TypeScript + Tailwind + shadcn/ui
- `@huggingface/transformers` with `Xenova/distilgpt2`
- Static export for GitHub Pages
