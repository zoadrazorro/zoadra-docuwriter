# Zoadra Docuwriter

A local-first manuscript writing studio designed for **auditable, human-drafted prose** stored as clean Markdown files in per-manuscript private Git repositories—with an optional left-side hook to connect to an externally running local worldbuilding wiki.

> **Transparency note:** This writing tool itself is openly developed with AI assistance ("vibe coded") in this public repository so anyone can inspect how it works. Individual manuscripts live in **separate, private Git repositories** on the author's machine, where every scene and chapter is saved as plain `.md` text with line-by-line Git commit history suitable for editorial or publisher provenance audits.

## Key Features

- **Auditable Markdown on Disk:** Every chapter and scene is saved directly in the manuscript folder tree (`1 Inspiration` through `7 Final Manuscript`) as clean `.md` files with lightweight YAML frontmatter—no opaque binary formats or JSON HTML blobs. Every `git diff` is human-readable line by line.
- **Built-in Per-Manuscript Git Provenance GUI:**
  - Automatically initializes a dedicated Git repository (`main`) named after each manuscript, with a clean `.gitignore` excluding snapshots, trash, and compiled exports.
  - Visual staging, **line-by-line unified diff viewer**, commit composer with word-count delta summaries, commit audit log viewer, and push controls directly in the studio.
  - One-click **Create Private GitHub Repo** via the `gh` CLI (strictly `--private`), or connect any custom private Git remote URL.
  - Optional **timed auto-commit checkpoints** (`5` / `10` / `15` / `30` min) + **auto-push** so GitHub's own server-side timestamps record your real-time drafting cadence.
  - Optional **non-invasive Drafting Telemetry trailers** on commits (`Active-Minutes`, `Keystrokes`, `Backspaces`, `Pasted-Chars`, `Word-Delta` — numeric counts only, zero keylogging).
  - Optional **SSH Commit Signing** for GitHub's green **Verified** badge: private keys stay strictly inside `~/.ssh/` (`chmod 600`) and are never copied into any repository; only the `.pub` key path is written to local `.git/config` and `~/.zoadra-docuwriter/config.json`.
- **Standard Novel Submission Manuscript DOCX Publishing:** One-click submission-ready `.docx` export formatted automatically to industry standard: US Letter (8.5" × 11"), 1-inch margins, 12pt Times New Roman (black), double-spaced with 0.5-inch first-line paragraph indents and zero extra blank lines between paragraphs, unnumbered Title Page (contact/agent info, approximate word count rounded to nearest thousand, genre, centered title and author/pen name), right-aligned ALL-CAPS running header (`LAST NAME / TITLE / Page #`) starting at page 1, fresh-page chapters, centered `#` or `* * *` scene breaks, and centered `The End` (named `Lastname_TITLE_YYYY-MM-DD.docx`).
- **Rich Mode & Document Mode Editor:** Distraction-free TipTap drafting with scene breaks, page breaks, synopsis/status/target inspector, snapshots, and stdlib Python export/compile to Standard Manuscript `.docx`, `.docx`, `.odt`, `.pdf`, `.rtf`, `.md`, and `.txt`.
- **Optional External Wiki Hook (Left Sidebar):**
  - Connects over local HTTP (default `http://localhost:4747`, stored only in user-local `~/.zoadra-docuwriter/config.json`) to an externally running local wiki without ever bundling or exposing wiki content in this repository.
  - Live **Supporting** panel organically surfaces matching reference articles as you type plain prose, plus an inline **Wiki Browser** and non-destructive phrase lookup — **without ever writing `[[wiki links]]` or wiki markup into your auditable manuscript `.md` files**. Works completely standalone when no wiki is connected.

## Quick Start

```bash
npm install
npm run build
npm start
```

The server starts on `http://localhost:4848` by default.

### Development

```bash
# Terminal 1: backend on :4848
npm run serve

# Terminal 2: Vite dev server on :5175 (proxies /api -> :4848)
npm run dev
```

### CLI & Environment Options

| Flag | Env Variable | Default | Description |
|---|---|---|---|
| `--port <n>` | `PORT` | `4848` | Server port |
| `--lan` / `--host <ip>` | `HOST` | `127.0.0.1` | Bind address (`--lan` binds `0.0.0.0`) |
| `--manuscripts <dir>` | `ZOADRA_MANUSCRIPTS_DIR` | `~/Documents/ZoadraDocuwriter/Manuscripts` | Root folder containing individual manuscript Git repos |
| `--wiki <url>` | `ZOADRA_WIKI_URL` | `http://localhost:4747` | External local wiki base URL (read-only proxy + optional publish) |
| `--no-open` | — | `false` | Do not auto-open the browser on start |

All personal settings (manuscripts root, external wiki URL, default Git author identity) are stored locally in `~/.zoadra-docuwriter/config.json` outside the repository.

## Privacy & Separation of Concerns

- **This repository (public):** Contains only the writing application source code.
- **Your manuscripts (private):** Live in separate per-manuscript Git repositories under your local manuscripts folder; exports, snapshots, and trash are `.gitignore`d so commit histories contain clean Markdown prose only.
- **Your worldbuilding wiki (external & private):** Runs separately on your own machine and is accessed solely via local loopback HTTP when enabled.
