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
  - **Physical Author Presence (macOS Touch ID):** Optionally require a **fresh macOS Touch ID fingerprint** (biometrics-only, no password shortcut, zero reuse window) before every commit—confirming the author is physically sitting at their Mac for each drafting checkpoint—with an explicit emergency fallback (macOS lock screen password or custom local backup password) if the fingerprint sensor ever fails.
  - Optional **SSH Commit Signing** for GitHub's green **Verified** badge: private keys stay strictly inside `~/.ssh/` (`chmod 600`) or Apple's Secure Enclave ([Secretive](https://github.com/maxgoedjen/secretive)) and are never copied into any repository; only the `.pub` key path is written to local `.git/config` and `~/.zoadra-docuwriter/config.json`.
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

## Physical Author Presence (macOS Touch ID Commit Verification)

To reinforce that every manuscript commit is created while the author is **physically present at their Mac**, Zoadra Docuwriter includes a native, zero-dependency macOS Touch ID gate ([`native/touchid.swift`](native/touchid.swift)) using Apple's `LocalAuthentication` framework:

- **Biometric-only on normal commits:** Uses `.deviceOwnerAuthenticationWithBiometrics` with `localizedFallbackTitle = ""` (no password button on normal prompts) and `touchIDAuthenticationAllowableReuseDuration = 0` so macOS demands a **fresh physical fingerprint touch on every single commit**—never reusing an earlier unlock.
- **Explicit, truthful commit trailers:** Each verified commit appends `Author-Presence: macOS-Touch-ID (biometric-only)` alongside optional drafting telemetry (`Drafting-Active-Minutes`, `Drafting-Keystrokes`, `Drafting-Backspaces`, `Drafting-Pasted-Chars`, `Drafting-Word-Delta`) and an SSH cryptographic signature (`Verified` on GitHub).
- **Emergency scanner fallback:** Configured on first run in case the fingerprint sensor is ever unavailable or broken. Defaults to your **macOS lock screen password** (verified natively via Apple `LocalAuthentication`; Docuwriter never sees or stores your Mac password) or an optional local salted-`scrypt` backup password, and transparently stamps fallback commits with `Author-Presence: macOS-Passcode (Touch-ID hardware fallback)` so the audit ledger stays completely honest.
- **Hardware-enforced silicon option:** For cryptographic signatures bound directly inside Apple's Secure Enclave hardware (or a FIDO2 hardware key), Docuwriter automatically detects public keys managed by [Secretive](https://github.com/maxgoedjen/secretive) alongside `~/.ssh/*.pub` and routes `SSH_AUTH_SOCK` automatically.

## Privacy & Separation of Concerns

- **This repository (public):** Contains only the writing application source code.
- **Your manuscripts (private):** Live in separate per-manuscript Git repositories under your local manuscripts folder; exports, snapshots, and trash are `.gitignore`d so commit histories contain clean Markdown prose only.
- **Your worldbuilding wiki (external & private):** Runs separately on your own machine and is accessed solely via local loopback HTTP when enabled.
