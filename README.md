<div align="center">

<img src="public/quill.svg" alt="Zoadra Docuwriter logo" width="76" height="76" />

# Zoadra Docuwriter

**A macOS writing studio that keeps a signed, timestamped, line-by-line history of every manuscript.**

Write in a distraction-free editor. Every checkpoint is saved as plain Markdown in a private Git repository, signed with a Touch ID–protected key, and stamped by an independent timestamp authority. When the book is done, export a standard submission manuscript in one click.

[![Download for macOS](https://img.shields.io/badge/Download-macOS%20App-6b3be0?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/zoadrazorro/zoadra-docuwriter/releases/latest)
[![Latest release](https://img.shields.io/github/v/release/zoadrazorro/zoadra-docuwriter?style=for-the-badge&label=release&color=14b4d9)](https://github.com/zoadrazorro/zoadra-docuwriter/releases/latest)
[![Platform: macOS with Touch ID](https://img.shields.io/badge/platform-macOS%20%7C%20Touch%20ID-000000?style=for-the-badge&logo=apple&logoColor=white)](#-install)
[![License: MIT](https://img.shields.io/badge/license-MIT-4bbf94?style=for-the-badge)](LICENSE)

**[Install](#-install)** · **[Getting started](#-getting-started)** · **[Secretive](#2-set-up-secretive-recommended)** · **[For publishers & agents](#-for-publishers-editors--literary-agents)** · **[Manuscript DOCX](#-standard-manuscript-docx)** · **[Developers](#-developer-guide)**

<br />

<img src="docs/screenshots/01-studio-git-provenance.png" alt="The Zoadra Docuwriter writing studio, with the live Git provenance panel, Touch ID commit gate, SSH signing status and drafting activity" width="100%" />

</div>

---

## ✨ Highlights

<table>
<tr>
<td width="50%" valign="top">
<strong>✍️ Plain-prose Markdown</strong><br />
Every scene is a clean <code>.md</code> file, organized in seven drafting stages from <code>1 Inspiration</code> to <code>7 Final Manuscript</code>. Nothing proprietary, nothing locked in.
</td>
<td width="50%" valign="top">
<strong>🛡️ Hardware-signed checkpoints</strong><br />
Sign commits with an Apple Secure Enclave key through <a href="https://github.com/maxgoedjen/secretive">Secretive</a>. The chip won't sign without your Touch ID, and GitHub shows each commit as <strong>Verified</strong>.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<strong>⏱ Independent timestamps</strong><br />
Each commit is stamped by an RFC 3161 timestamp authority (FreeTSA, with DigiCert as fallback), so a reviewer can verify when a version existed.
</td>
<td width="50%" valign="top">
<strong>📊 Drafting activity</strong><br />
Each commit records typing, paste and drop counts and checks them against the actual changes, flagging text that arrived from outside the editor.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<strong>🔒 Private by default</strong><br />
Each manuscript is its own private Git repository. Docuwriter only ever creates private GitHub repos for manuscripts.
</td>
<td width="50%" valign="top">
<strong>📄 Submission-ready DOCX</strong><br />
One click produces a manuscript in standard novel submission format, plus <code>.pdf</code>, <code>.odt</code>, <code>.rtf</code>, <code>.md</code> and <code>.txt</code>.
</td>
</tr>
</table>

> [!IMPORTANT]
> **macOS only.** Author-presence checks use Apple's [`LocalAuthentication`](native/touchid.swift) framework and Touch ID, so Docuwriter runs on Apple Silicon and Intel Macs with Touch ID.

> [!NOTE]
> **Open tooling, private prose.** This app is developed in the open with AI assistance, so anyone can inspect every line of its code. Your manuscripts never live here: each one is a separate private repository on your Mac containing only your Markdown prose and its signed revision history.

---

## 📦 Install

### Option A: Download the app (recommended)

Download from the **[latest release](https://github.com/zoadrazorro/zoadra-docuwriter/releases/latest)**. No Node.js or Xcode needed.

| Your Mac | Download |
|---|---|
| Apple Silicon (M1 and later) | `Zoadra-Docuwriter-<version>-arm64.dmg` |
| Intel with Touch ID | `Zoadra-Docuwriter-<version>-x64.dmg` |

Each release includes a `SHA256SUMS.txt`. To check your download:

```bash
shasum -a 256 -c SHA256SUMS.txt --ignore-missing
```

1. Open the `.dmg` and drag **Zoadra Docuwriter** into **Applications**.
2. **First launch.** The app isn't notarized with a paid Apple Developer ID, so macOS may block it. Right-click the app and choose **Open**, or clear the download flag in Terminal:

   ```bash
   xattr -cr "/Applications/Zoadra Docuwriter.app"
   ```

   If macOS still says the app **"is damaged and can't be opened"**, the app's signature is broken, not the app. Re-sign it locally with an ad-hoc signature (the `-`), then open it again:

   ```bash
   codesign --force --deep --sign - "/Applications/Zoadra Docuwriter.app"
   ```

3. Launch Docuwriter. The first-run Touch ID setup opens automatically. Git and Python 3 are used for version control and DOCX export; macOS offers to install them the first time they're needed if they're missing.
4. **Recommended:** install [Secretive](https://github.com/maxgoedjen/secretive) for hardware-backed signing. See [Set up Secretive](#2-set-up-secretive-recommended).

### Option B: Run from source

<details>
<summary><strong>Requirements</strong></summary>

| Requirement | Version | Check |
|---|---|---|
| macOS with enrolled Touch ID | macOS 13+ | `bioutil -r` |
| Xcode Command Line Tools | provides `swiftc` and `git` | `xcode-select --install` |
| Node.js and npm | Node 20+ | `node -v` |
| Python 3 | 3.9+ (standard library only) | `python3 --version` |
| Git | 2.34+ (SSH commit signing) | `git --version` |
| OpenSSH | 8.2+ (macOS ships a newer version) | `ssh -V` |
| [Secretive](https://github.com/maxgoedjen/secretive) *(recommended)* | must be running when you commit | `brew install --cask secretive` |
| GitHub CLI *(optional)* | private repo creation and key registration | `brew install gh && gh auth login` |

</details>

```bash
git clone https://github.com/zoadrazorro/zoadra-docuwriter.git
cd zoadra-docuwriter
npm install
npm run build

npm start              # web app at http://localhost:4848
npm run electron       # or the desktop window
npm run dist:mac       # or build your own .dmg installers into release/
```

Use `npm run serve` to start the server without opening a browser tab.

---

## 🚀 Getting started

### 1. Set up Touch ID

On first launch, the **Physical Author Presence** dialog opens:

1. Check that it shows **✓ macOS Touch ID detected and ready on this Mac**.
2. Click **👆 Test Touch ID Now**.
3. Keep **Require Touch ID fingerprint on every commit** turned on.
4. Choose a fallback in case the Touch ID sensor ever fails:
   - **macOS Lock Screen Password** *(recommended)*. Checked by macOS itself; Docuwriter never sees or stores it.
   - **Custom backup password.** Stored only as a salted `scrypt` hash in `~/.zoadra-docuwriter/config.json`.

<div align="center">
<img src="docs/screenshots/06-touchid-first-run.png" alt="First-run setup dialog for Touch ID and the macOS Lock Screen Password fallback" width="80%" />
</div>

### 2. Set up Secretive (recommended)

[Secretive](https://github.com/maxgoedjen/secretive) keeps your signing key in the Mac's Secure Enclave chip. The private key can never be copied off your Mac, and with **Require Authentication** on, the chip won't sign anything without your Touch ID or Mac password, even from Terminal. This is the only setup that earns the **🛡️ Hardware Touch ID** badge.

1. **Install and open Secretive.** Run `brew install --cask secretive`, or download it from its [releases page](https://github.com/maxgoedjen/secretive/releases). Finish its first-run setup so its agent is running. You don't need to change your shell's `SSH_AUTH_SOCK`; Docuwriter connects to Secretive's agent itself.
2. **Create a key with Require Authentication on.** In Secretive, click **+**, name the key (for example `WritingSecret`) and require authentication every time it's used.

   > **⚠ Secretive sets this when the key is created, and it can't be changed later.** If an existing key signs without asking for Touch ID, create a new key.

3. **Keep Secretive running whenever you commit.** If it's closed, Docuwriter stops the commit and asks you to open Secretive. If you cancel the Touch ID prompt, nothing is committed.

<details>
<summary><strong>Check your key from Terminal</strong></summary>

The first command lists Secretive's public keys without any prompt. The second signs a throwaway message, and a Touch ID prompt should appear first. The `secretive-keys/` folder is filled the first time Docuwriter scans for keys.

```bash
SSH_AUTH_SOCK=~/Library/Containers/com.maxgoedjen.Secretive.SecretAgent/Data/socket.ssh ssh-add -L

echo test | SSH_AUTH_SOCK=~/Library/Containers/com.maxgoedjen.Secretive.SecretAgent/Data/socket.ssh \
  ssh-keygen -Y sign -n test -f ~/.zoadra-docuwriter/secretive-keys/<your-key>.pub
```

</details>

<details>
<summary><strong>How Docuwriter connects to Secretive</strong></summary>

- macOS Sonoma and later block apps from reading another app's `~/Library/Containers` folder without Full Disk Access. So Docuwriter doesn't read Secretive's files; it asks Secretive's running agent for its public keys (`ssh-add -L`), which needs no extra permission and shows no prompt.
- Each public key is copied to `~/.zoadra-docuwriter/secretive-keys/<label>-<sha8>.pub` so `git`, `ssh-keygen` and `gh` can read it. Only public keys are copied.
- A key in that folder counts as hardware-backed only while Secretive's agent is serving that exact key. Docuwriter checks again right before every hardware-signed commit, so a software key dropped into the folder is rejected.

</details>

> [!NOTE]
> **Secure Enclave keys can't be backed up.** If you replace or wipe your Mac, create a new key and switch to it. Keep the old key in each manuscript's `./allowed_signers` and registered on GitHub, so the commits it signed still verify.

### 3. Turn on commit signing

> [!CAUTION]
> **Private keys never go in a repository.** Docuwriter only accepts `.pub` paths, and private keys stay in the Secure Enclave or in `~/.ssh/`.

1. Open **Git → Setup** in a manuscript, or **⚙ Local Settings** in the Manuscripts Lobby to set the default for new manuscripts.
2. Choose your signing key. With Secretive open, you'll see **✓ Secretive connected — N Secure Enclave key(s) detected** and a **🛡️ Switch to Secretive Key** button. Click **↻ Rescan Keys** after adding a key in Secretive.

   You can also use a key in `~/.ssh/`, or click **＋ New Software Key** in Git → Setup to create a passphrase-protected Ed25519 key. If a software key's passphrase is in the macOS Keychain (`ssh-add --apple-use-keychain`), Docuwriter loads it before each signed commit.
3. **Register the public key on GitHub as a Signing Key.** GitHub keeps signing keys separate from login keys. Use any of these:
   - Click **Copy .pub**, then in GitHub go to **Settings → SSH and GPG keys → New SSH key**, set **Key type** to **Signing Key**, and paste.
   - Run `gh auth refresh -h github.com -s admin:ssh_signing_key` once, then click **Register .pub as GitHub Signing Key**.
   - From Terminal: `gh ssh-key add <key>.pub --type signing --title "WritingSecret (Secure Enclave)"`
4. **Commit with an email on your GitHub account.** GitHub only verifies commits whose author email belongs to your account. Your private noreply address (`<id>+<username>@users.noreply.github.com`, under **Settings → Emails**) always works.

#### Check that GitHub verifies your commits

```bash
# Signing Keys on your GitHub account (needs the admin:ssh_signing_key scope above)
gh api user/ssh_signing_keys --jq '.[] | "\(.title)  \(.key[0:40])…"'

# Your key's fingerprint, to compare with GitHub → Settings → SSH and GPG keys
ssh-keygen -lf ~/.zoadra-docuwriter/secretive-keys/<your-key>.pub

# In a manuscript repo: local signature status (%G?) and signing key (%GK) per commit
git log --format='%h %G? %GK %s'

# After pushing: GitHub's verdict on the latest commit (replace OWNER/REPO)
gh api repos/OWNER/REPO/commits/$(git rev-parse HEAD) --jq '.commit.verification | {verified, reason}'
```

| You see | It means | Fix |
|---|---|---|
| `G` | Good signature from a key in `./allowed_signers` | — |
| `U` | Good signature from a key that isn't in `./allowed_signers`, such as an older key | Add that key's line to `./allowed_signers` and commit it |
| `"verified": true`, `"reason": "valid"` | GitHub shows the **Verified** badge | — |
| `"reason": "unknown_key"` | The key isn't registered as a **Signing Key** on your account | Register it (step 3). Already-pushed commits update once it's added |
| `"reason": "unverified_email"` or `"bad_email"` | The commit email isn't on your account | Use your noreply address (step 4) |

> [!TIP]
> When you switch keys, **leave the old key registered on GitHub and listed in `./allowed_signers`**. Removing it turns older commits back to Unverified.

### 4. Write and back up to a private repository

<div align="center">
<img src="docs/screenshots/05-manuscripts-lobby.png" alt="Manuscripts Lobby with manuscript cards, seven-stage progress bars and Git status badges" width="88%" />
</div>

1. Click **＋ New Manuscript**. Docuwriter creates `~/Documents/ZoadraDocuwriter/Manuscripts/<Title>` with its own Git repository on `main`, a `.gitignore` (excluding `.snapshots/`, `.trash/` and `Exports/`), and your default signing and Touch ID settings.
2. In **Git → Setup**, click **🔒 Create Private Repo & Push**, or paste the URL of any private remote. Docuwriter only ever runs `gh repo create --private`.
3. In **Git → Changes**, turn on **Timed auto-commit** and **Auto-push** to keep a steady, signed record of your drafting on GitHub.

### 5. Optional: connect a local wiki

If you keep a separate local worldbuilding wiki (default `http://localhost:4747`), turn on the **External Local Wiki Hook** in **⚙ Local Settings**. Docuwriter talks to it only over local loopback and shows read-only reference cards in the sidebar for names near your cursor. It never imports wiki data or inserts wiki links into your `.md` files, and it works normally when no wiki is running.

---

## 🛡️ For publishers, editors & literary agents

An author can give you read-only access to a manuscript's private repository. Everything below can be checked with standard Git and OpenSSL tools.

### What the record contains

| Layer | What it gives you | Where to look |
|---|---|---|
| **Plain-prose Markdown** | Every scene as clean UTF-8 Markdown across seven drafting stages, so `git diff` shows each sentence as it changed | Any `.md` file and its history |
| **Signed commits** | Each commit is signed with the author's SSH key. `./allowed_signers` is committed in the repo, so you can verify offline | `git log --show-signature`, GitHub's **Verified** badge |
| **Author-presence trailer** | Records how the author confirmed they were present for each commit (see the table below) | `Author-Presence:` trailer |
| **RFC 3161 timestamps** | A third-party timestamp authority signs the raw commit object (including its signature), proving it existed by that time. Git's own dates can be set to anything; these can't | `refs/notes/rfc3161`, `openssl ts -verify` |
| **Drafting activity** | Keystroke, paste and drop counts, checked on the server against the actual staged changes. Text that arrived from outside the editor is flagged `Drafting-Consistency: mismatch`, or blocked in strict mode | `Drafting-*` trailers |

<div align="center">
<table>
<tr>
<td width="50%" align="center">
<img src="docs/screenshots/02-audit-log-verified.png" alt="Audit Log showing verified signatures, presence badges and drafting activity" />
<br />
<sub><strong>Audit Log:</strong> signature status, presence badge and drafting activity for each commit.</sub>
</td>
<td width="50%" align="center">
<img src="docs/screenshots/03-commit-signature-diff.png" alt="Signed commit view showing a Good git signature, the Author-Presence trailer, drafting trailers and a line-by-line diff" />
<br />
<sub><strong>Signed commit:</strong> <code>Good "git" signature</code>, trailers and a line-by-line prose diff.</sub>
</td>
</tr>
</table>
</div>

### Author-presence levels

| Level | How it works | Commit trailer | Badge |
|---|---|---|---|
| **Hardware key** *(strongest)* | Signed with a Secure Enclave key in Secretive or a FIDO2 `sk-ssh` key. The hardware refuses to sign without a touch, so a valid signature is itself evidence of presence | `Hardware-Biometric-Key` | 🛡️ Hardware Touch ID |
| **App Touch ID gate** | Docuwriter asks for Touch ID before committing, but the signing key is a software key that could also be used outside the app | `App-Touch-ID-Gate (software-key; not hardware-bound)` | 👆 App Touch ID |
| **Fallback** | The author's Mac password or backup password, used only when the Touch ID sensor fails | `macOS-Passcode` / `Backup-Password` | 🔐 Mac Passcode / 🔐 Backup Pass |
| **None** | No trailer, or Touch ID turned off for the manuscript | — | Treat as **unverified for presence** |

The 🛡️ badge appears only when the commit's signature verifies **and** the signing key is confirmed as hardware-backed. Typing the trailer by hand with a software key doesn't earn it.

### Audit commands

```bash
# 1. Use the repo's committed allowed_signers and fetch the timestamp notes
git config --local gpg.ssh.allowedSignersFile ./allowed_signers
git fetch origin refs/notes/rfc3161:refs/notes/rfc3161

# 2. Every commit's signature, timestamp note and changed files
git log --show-signature --notes=rfc3161 --stat

# 3. One line per commit: signature status, date, presence, pastes, drops, consistency
git log --format="%h %G? %ai %s | %(trailers:key=Author-Presence,valueonly) | %(trailers:key=Drafting-Pasted-Chars,valueonly) | %(trailers:key=Drafting-Dropped-Chars,valueonly) | %(trailers:key=Drafting-Consistency,valueonly)"

# 4. Verify one commit's RFC 3161 token yourself (FreeTSA example; get cacert.pem and tsa.crt from freetsa.org)
HASH=$(git rev-parse HEAD)
git notes --ref=rfc3161 show "$HASH" | awk '/BEGIN RFC3161/{f=1;next}/END RFC3161/{f=0}f' | base64 -d > commit.tsr
git cat-file commit "$HASH" > commit.obj
openssl ts -verify -in commit.tsr -data commit.obj -CAfile cacert.pem -untrusted tsa.crt

# 5. Line-by-line history of one chapter
git log -p -- "7 Final Manuscript/<chapter>.md"
```

> [!TIP]
> **What this does and doesn't prove.** The record shows which key signed each checkpoint, that a hardware-key commit needed the author's touch, when each timestamped version existed, and that the history hasn't been rewritten. No software can prove who composed each sentence; someone could still retype text from another screen. Treat the record as strong supporting evidence alongside the author's contractual warranty of originality, not as proof of authorship on its own.

---

## 📄 Standard manuscript DOCX

When a draft reaches `7 Final Manuscript`, click **📄 Publish Manuscript** to create a `.docx` in standard novel submission format. It's built by a standard-library Python exporter, [`python/docexport.py`](python/docexport.py).

<div align="center">
<img src="docs/screenshots/04-manuscript-docx-publisher.png" alt="Manuscript DOCX publisher showing the generated filename and running header preview" width="80%" />
</div>

| | Formatting |
|---|---|
| **Filename** | `Lastname_SHORT_TITLE_YYYY-MM-DD.docx`, saved to the git-ignored `Exports/` folder and downloaded |
| **Page** | US Letter, 1" margins |
| **Text** | 12 pt Times New Roman, black, double-spaced, one space after sentences |
| **Paragraphs** | Left-aligned, 0.5" first-line indent, no blank lines between paragraphs |
| **Title page** | No header or page number. Contact details (and agent, if any) top left; approximate word count and genre top right; centered title, "by" and pen name |
| **Running header** | `LASTNAME / SHORT TITLE / Page #`, right-aligned, numbering from 1 at Chapter 1 |
| **Chapters & scenes** | Each chapter on a new page, centered `#` or `* * *` scene breaks, italics kept, centered **The End** at the close |

You can also export any scene or folder to `.docx`, `.pdf`, `.odt`, `.rtf`, `.md` or `.txt`.

---

## 🔐 Security & privacy

- **No private keys in repositories.** Private keys stay in the Secure Enclave or in `~/.ssh/` (`0600`). Software keys created in Docuwriter need a passphrase of at least 8 characters.
- **Live hardware-key check.** A Secretive key counts as hardware-backed only while Secretive's agent serves that exact key, checked again before every hardware-signed commit.
- **Local settings stay local.** Paths, your pen name and the backup-password hash (salted `scrypt`) live only in `~/.zoadra-docuwriter/config.json`.
- **Private manuscript repos only.** [`server/git.js`](server/git.js) always creates GitHub repos with `--private`.
- **No keylogging.** Drafting activity is stored as counts only, in your own private commits.
- **Local server protection.** The server accepts only loopback `Host` headers and blocks cross-origin `POST`, `PUT`, `PATCH` and `DELETE` requests, so websites can't change your settings.
- **No wiki leakage.** Saved `.md` files never contain wiki link syntax or wiki media URLs.

---

## 💻 Developer guide

### Architecture

```mermaid
flowchart LR
  subgraph Public["Public repo: zoadra-docuwriter (MIT)"]
    UI["React + TipTap + Tailwind UI"]
    SRV["Express server (:4848)"]
    PY["Python exporter (DOCX, PDF, ODT, RTF)"]
    TID["native/touchid.swift (LocalAuthentication)"]
  end

  subgraph Local["This Mac only"]
    CFG["~/.zoadra-docuwriter/ (config.json, allowed_signers, secretive-keys/)"]
    SEC["Secretive agent (Secure Enclave key)"]
    SSH["~/.ssh/ (software keys)"]
  end

  subgraph Private["Private repo per manuscript"]
    MD["1 Inspiration/ … 7 Final Manuscript/*.md"]
    GIT[".git/ (signed commits, trailers, refs/notes/rfc3161)"]
  end

  subgraph Optional["Optional, loopback only"]
    WIKI["Local wiki (:4747)"]
  end

  UI --> SRV
  SRV --> PY
  SRV --> TID
  SRV -. reads/writes .-> CFG
  SRV -. lists keys, signs .-> SEC
  SRV -. signs .-> SSH
  SRV --> MD
  SRV --> GIT
  SRV -. read-only lookups .-> WIKI
```

### Repository layout

| Path | Purpose |
|---|---|
| [`electron/main.js`](electron/main.js) | Electron wrapper that runs the local server inside the macOS app |
| [`server/index.js`](server/index.js) | Express API server, static `dist/` hosting and route wiring |
| [`server/git.js`](server/git.js) | Per-manuscript Git: diffs, SSH signing, Secretive discovery and live-key checks, private GitHub repos, trailers |
| [`server/timestamp.js`](server/timestamp.js) | RFC 3161 timestamp requests and verification |
| [`server/writer.js`](server/writer.js) | Manuscript lifecycle, seven-stage folders, snapshots and exports |
| [`server/markdownDoc.js`](server/markdownDoc.js) | Lossless TipTap HTML ↔ Markdown with YAML frontmatter |
| [`server/touchid.js`](server/touchid.js) | Builds and runs the Touch ID helper; backup-password checks |
| [`server/config.js`](server/config.js) | Reads and writes `~/.zoadra-docuwriter/config.json` |
| [`server/wikiProxy.js`](server/wikiProxy.js) | Optional loopback proxy to a local wiki |
| [`native/touchid.swift`](native/touchid.swift) | Touch ID gate using `LocalAuthentication` |
| [`python/docexport.py`](python/docexport.py) | Exporter for `manuscript-docx`, `docx`, `pdf`, `odt`, `rtf`, `md`, `txt` |
| [`src/components/`](src/components/) | React studio: `WriteSplash`, `WriteStudio`, `DocEditor`, `GitPanel`, `SecretiveStatus`, `ProjectBrowser`, `Inspector`, `WikiColumn` |
| [`scripts/build-macos-helpers.sh`](scripts/build-macos-helpers.sh) | Builds the universal (`arm64` + `x86_64`) Touch ID helper for releases |
| [`scripts/verify-secretive.mjs`](scripts/verify-secretive.mjs) | Secretive signing tests (`npm run verify:secretive`) |

### Development

```bash
npm run serve             # Express backend on http://127.0.0.1:4848
npm run dev               # Vite dev server on http://127.0.0.1:5175 (proxies /api)
npm run verify:secretive  # Secretive tests: stand-in agent, throwaway home, no Touch ID prompts
npm run build             # production build, then npm start
```

The ports avoid a local wiki's usual `:4747` and `:5173`.

<details>
<summary><strong>Command-line flags and environment variables</strong></summary>

| Flag | Environment variable | Default | Purpose |
|---|---|---|---|
| `--port <n>` | `PORT` | `4848` | Local HTTP port |
| `--host <ip>` / `--lan` | `HOST` | `127.0.0.1` | Bind address (`--lan` binds `0.0.0.0`) |
| `--manuscripts <dir>` | `ZOADRA_MANUSCRIPTS_DIR` | `~/Documents/ZoadraDocuwriter/Manuscripts` | Folder holding the manuscript repos |
| `--wiki <url>` | `ZOADRA_WIKI_URL` | `http://localhost:4747` | Optional local wiki |
| `--python <bin>` | `ZOADRA_PYTHON` | `python3` | Python used for exports |
| `--no-open` | — | off | Don't open a browser tab on start |

</details>

<details>
<summary><strong>REST API</strong></summary>

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/config` | `GET`, `PUT` | Read or update local settings (never returns the password hash) |
| `/api/presence/status`, `/api/presence/test` | `GET`, `POST` | Touch ID availability and fallback; run a test prompt |
| `/api/write/projects`, `/api/write/project` | `GET`, `POST`, `PUT` | List, create and update manuscripts |
| `/api/write/tree`, `/api/write/doc` | `GET`, `POST`, `PUT` | Folder tree and word counts; read, create and save scenes |
| `/api/write/folder`, `/move`, `/item` | `POST`, `DELETE` | Create folders, move or rename scenes, move to `.trash/` |
| `/api/write/snapshots`, `/snapshot` | `GET` | List and view local snapshots |
| `/api/write/export`, `/compile` | `POST` | Export a scene or compile a folder |
| `/api/git/status`, `/init`, `/identity` | `GET`, `POST` | Repo status, signing status and Git identity |
| `/api/git/diff`, `/stage`, `/unstage` | `GET`, `POST` | Diffs and staging |
| `/api/git/commit`, `/log`, `/timestamp` | `POST`, `GET` | Signed commits with trailers, audit log, RFC 3161 stamps |
| `/api/git/remote`, `/push`, `/github-private` | `POST` | Remotes, push, private GitHub repo creation |
| `/api/git/ssh-keys` | `GET` | Signing keys plus `secretive: { installed, agentRunning, keyCount }` |
| `/api/git/ssh-keygen`, `/ssh-register-github`, `/signing` | `POST` | Create a software key, register a GitHub Signing Key, configure signing |
| `/api/wiki/*` | `GET`, `POST` | Optional local wiki proxy |

</details>

---

## 📜 License

MIT © 2026 Zoadra J. Zorro. See [`LICENSE`](LICENSE).
