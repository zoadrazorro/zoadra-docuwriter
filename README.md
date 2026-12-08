<div align="center">

<img src="public/quill.svg" alt="Zoadra Docuwriter" width="76" height="76" />

# Zoadra Docuwriter

**A macOS-native manuscript writing studio engineered for publisher-auditable, human-written prose — pairing pure Markdown Git ledgers, Touch ID physical-presence verification, SSH commit signing, and one-click Standard Novel Manuscript DOCX export.**

[![Download macOS .dmg](https://img.shields.io/badge/Download-macOS%20App%20(.dmg)-6b3be0?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/zoadrazorro/zoadra-docuwriter/releases/latest)
[![macOS Only — Touch ID](https://img.shields.io/badge/platform-macOS%20Only%20(Touch%20ID)-000000?style=for-the-badge&logo=apple&logoColor=white)](#-macos-setup--quick-start)
[![License: MIT](https://img.shields.io/badge/license-MIT-4bbf94?style=for-the-badge)](LICENSE)
[![Swift LocalAuthentication](https://img.shields.io/badge/Touch%20ID-Swift%20LocalAuthentication-F05138?style=for-the-badge&logo=swift&logoColor=white)](#2-physical-author-presence-hardware-enforced-vs-app-level-touch-id)

<br />

[![For Publishers & Agents](https://img.shields.io/badge/For%20Publishers%20%26%20Agents-Audit%20Safeguards-6b3be0?style=flat-square)](#-for-publishers-editors--literary-agents)
[![macOS Quick Start](https://img.shields.io/badge/Quick%20Start-Run%20on%20macOS-14b4d9?style=flat-square)](#-macos-setup--quick-start)
[![Manuscript DOCX](https://img.shields.io/badge/Export-Standard%20Manuscript%20DOCX-d2a347?style=flat-square)](#-standard-novel-submission-manuscript-docx)
[![Developer Guide](https://img.shields.io/badge/Developers-Architecture%20%26%20API-4bbf94?style=flat-square)](#-developer-guide--architecture)

<br />

<img src="docs/screenshots/01-studio-git-provenance.png" alt="Zoadra Docuwriter Writing Studio with Live Git Provenance, Touch ID Commit Gate, SSH Signing, and Drafting Telemetry" width="100%" />

</div>

---

> [!IMPORTANT]
> **Why macOS Only?**
> Zoadra Docuwriter targets **macOS exclusively** (Apple Silicon and Intel Macs with Touch ID) because its physical author-presence verification invokes Apple's native [`LocalAuthentication`](native/touchid.swift) biometric framework directly — enforcing a **fresh Touch ID fingerprint** on every manuscript commit with Apple Keychain and Apple Secure Enclave integration.

> [!NOTE]
> **Open Tooling, Handwritten Prose (Transparency Statement)**
> This open-source writing application itself is transparently developed with AI assistance ("vibe coded") in this public repository so anyone — authors, editors, and publishers — can inspect every line of code. **Individual manuscripts live in strictly separate, private Git repositories** on the author's Mac, containing pure human-drafted Markdown prose with zero bundled lore, zero wiki markup, and a complete, cryptographically signed, Touch-ID-gated revision history built specifically for editorial provenance audits.

---

## 🛡️ For Publishers, Editors & Literary Agents

When an editor, literary agent, or publisher audits a manuscript produced in Zoadra Docuwriter, the author can grant read-only access to the manuscript's private Git repository. Every safeguard below is designed to make human drafting cadence, physical presence, and line-by-line revision history immediately inspectable using standard Git tooling — with no proprietary lock-in.

### Five-Layer Authorship Provenance Architecture

| Safeguard | What It Provides | Where to Inspect It |
|---|---|---|
| **1. Pure Prose Markdown (`.md`)** | Every chapter and scene is stored directly on disk across 7 drafting stages (`1 Inspiration` → `7 Final Manuscript`) as clean UTF-8 Markdown with lightweight YAML frontmatter, explicit `<!-- indent -->` paragraph markers, and **zero** wiki markup (`[[...]]` or local media URLs). | Any `.md` file and every `git diff` |
| **2. Hardware-Enforced Biometric Signing (Recommended) & App Touch ID Gate** | **Strongest mode:** Sign with an **Apple Secure Enclave key** in [Secretive](https://github.com/maxgoedjen/secretive) set to require Touch ID on every signature, or a **FIDO2 hardware key** (`sk-ssh`). Because the silicon itself refuses to sign without a physical touch, **the valid signature itself evidences physical presence** — even from Terminal. Only hardware-gated keys earn the `🛡️ Hardware Touch ID` badge (`Author-Presence: Hardware-Biometric-Key`). Software `~/.ssh/` keys paired with [`native/touchid.swift`](native/touchid.swift) are honestly labeled `Author-Presence: App-Touch-ID-Gate (software-key; not hardware-bound)`. Any commit missing a presence trailer (or with `requireTouchId: false`) should be treated by auditors as **unverified for presence**. | GitHub green **Verified** badge, `./allowed_signers`, and `Author-Presence:` trailer |
| **3. Committed `./allowed_signers` Verification** | Enabling SSH signing automatically writes `./allowed_signers` directly inside the manuscript repository (alongside `README.md`) so any auditor who clones the repo can immediately verify signatures offline with `git log --show-signature`. Software keys generated by Docuwriter require an 8+ character passphrase (never passphrase-free). | `./allowed_signers` & `git log --show-signature` |
| **4. Independent RFC 3161 External Timestamps** | Because Git commit dates can be set locally and force-pushed, Docuwriter timestamps each raw Git commit object (`git cat-file commit <hash>`, covering tree + parent + SSH signature) against an independent **RFC 3161 Time Stamping Authority** (FreeTSA with DigiCert fallback) and attaches the verifiable `.tsr` token as a Git Note (`refs/notes/rfc3161`, pushed alongside `main`). Pair with GitHub branch protection blocking force-pushes on `main` (note: private-repo branch protection requires a paid GitHub plan; RFC 3161 tokens work independently of GitHub plan tier). | `refs/notes/rfc3161` (`git log --notes=rfc3161`) & `openssl ts -verify` |
| **5. Server-Checked Drafting Telemetry Trailers** | Counts-only editor metrics (keystrokes, backspaces, pasted chars, **dragged-and-dropped chars**, and active minutes) are **cross-checked on the server against the actual staged `.md` prose diff** before committing. External edits (VS Code, scripts, `cat >`) or tampered client counts are automatically flagged with `Drafting-Consistency: mismatch (+N unaccounted chars outside editor)` — or blocked outright when strict mode is enabled. | `Drafting-Actual-Added-Chars` & `Drafting-Consistency:` commit trailers |

<div align="center">
<table>
<tr>
<td width="50%" align="center">
<img src="docs/screenshots/02-audit-log-verified.png" alt="Audit Log showing Verified SSH signatures, Touch ID presence badges, and Drafting Telemetry" />
<br />
<sub><strong>Audit Log:</strong> Every commit displays its SSH verification state (<code>✓ Verified</code>), biometric presence (<code>👆 Touch ID</code>), and session telemetry.</sub>
</td>
<td width="50%" align="center">
<img src="docs/screenshots/03-commit-signature-diff.png" alt="Signed commit patch viewer showing Good git signature, Author-Presence trailer, Drafting telemetry, and line-by-line diff" />
<br />
<sub><strong>Line-by-Line Signed Patch:</strong> Full <code>git show --show-signature</code> output with <code>Good "git" signature</code>, <code>Author-Presence</code>, telemetry trailers, and color-coded prose diffs.</sub>
</td>
</tr>
</table>
</div>

### 2. Physical Author Presence: Hardware-Enforced vs. App-Level Touch ID

Zoadra Docuwriter draws a strict, honest boundary between **cryptographically bound hardware presence** and **app-level workflow checks**:

- **Gold Standard — Hardware-Biometric Signing Key ([Secretive](https://github.com/maxgoedjen/secretive) Secure Enclave or FIDO2 `sk-ssh`):** When you configure a Secure Enclave key in Secretive set to require Touch ID on every signature (or a FIDO2 hardware key), the hardware silicon itself refuses to sign any commit — even from Terminal — without a physical touch. Docuwriter asks Secretive's live agent (`socket.ssh`, via `ssh-add -L`) for its public keys, so no Full Disk Access is needed, and copies them to `~/.zoadra-docuwriter/secretive-keys/` where `git`, `ssh-keygen` and `gh` can read them. Before stamping the hardware trailer it re-checks that Secretive's agent still serves that exact key, so a software `.pub` dropped into that folder is rejected. It routes `SSH_AUTH_SOCK` automatically, and this is the **only** path that earns the `🛡️ Hardware Touch ID` badge (`Author-Presence: Hardware-Biometric-Key`).
- **App-Level Touch ID Gate (Software `~/.ssh/` key):** When signing with a passphrase-protected software key in `~/.ssh/`, [`native/touchid.swift`](native/touchid.swift) invokes `.deviceOwnerAuthenticationWithBiometrics` (no password shortcut, `touchIDAuthenticationAllowableReuseDuration = 0`) right before committing. Because a software key can still be invoked outside the app, these commits are transparently labeled `Author-Presence: App-Touch-ID-Gate (software-key; not hardware-bound)` — never presented as hardware-bound.
- **Honest emergency hardware fallback:** Configured during First-Run Setup in case a Mac's Touch ID sensor fails. Defaults to the **macOS Lock Screen Password** (verified natively via Apple `LocalAuthentication`; Docuwriter never sees or stores your Mac password) or an optional local salted-`scrypt` backup password, and explicitly stamps `Author-Presence: macOS-Passcode (Touch-ID hardware fallback)`.
- **Missing trailers:** Because `requireTouchId` is configurable per manuscript in `manuscript.json`, auditors should treat any commit lacking a verified signature and `Author-Presence` trailer as **unverified for physical presence**.

<div align="center">
<img src="docs/screenshots/06-touchid-first-run.png" alt="First-Run Author Presence Setup modal configuring Touch ID and macOS Lock Screen Password fallback" width="84%" />
<br />
<sub><strong>First-Run Setup:</strong> Detects macOS Touch ID hardware, lets you test your fingerprint immediately, and configures an honest emergency fallback if the sensor ever fails.</sub>
</div>

### Publisher Audit Commands (Verify Any Manuscript Locally)

Once granted read access to a manuscript's private Git repository, an editor or technical reviewer can verify signatures, RFC 3161 external timestamps, and server-checked telemetry offline in seconds:

```bash
# 1. Point Git at the manuscript's committed ./allowed_signers file and fetch RFC 3161 timestamp notes
git config --local gpg.ssh.allowedSignersFile ./allowed_signers
git fetch origin refs/notes/rfc3161:refs/notes/rfc3161

# 2. Verify every commit's SSH signature, RFC 3161 TSA note, and diff stats
git log --show-signature --notes=rfc3161 --stat

# 3. Audit presence tier, pastes, drops, and server-checked diff consistency across all commits
git log --format="%h %G? %ai %s | %(trailers:key=Author-Presence,valueonly) | %(trailers:key=Drafting-Pasted-Chars,valueonly) | %(trailers:key=Drafting-Dropped-Chars,valueonly) | %(trailers:key=Drafting-Consistency,valueonly)"

# 4. Independently verify a commit's RFC 3161 external timestamp token (example for FreeTSA)
HASH=$(git rev-parse HEAD)
git notes --ref=rfc3161 show "$HASH" | awk '/BEGIN RFC3161/{f=1;next}/END RFC3161/{f=0}f' | base64 -d > commit.tsr
git cat-file commit "$HASH" > commit.obj
openssl ts -verify -in commit.tsr -data commit.obj -CAfile cacert.pem -untrusted tsa.crt

# 5. Inspect line-by-line prose evolution of any chapter
git log -p -- "7 Final Manuscript/Chapter 1 - The Tidal Regulator.md"
```

> [!TIP]
> **Honest Scope Note for Publishers**
> No client-side writing tool is mathematically foolproof — like Google Docs Version History or Word Track Changes, software cannot prevent someone from reading a second monitor and manually retyping text. With a **fingerprint-gated hardware key** (Secretive Secure Enclave or FIDO2 `sk-ssh`), **RFC 3161 external timestamps** (`refs/notes/rfc3161`), **committed `./allowed_signers`**, and **server-checked diff consistency** (`Drafting-Consistency: ok`), you can independently verify that every commit was signed by a hardware key requiring physical touch, existed before each third-party TSA timestamp, and matches the recorded typing/paste/drop counts across messy stage-by-stage revisions (`1 Inspiration` → `7 Final Manuscript`) alongside the author's contractual warranty.

---

## 📄 Standard Novel Submission Manuscript DOCX

When a draft reaches `7 Final Manuscript`, click **📄 Publish Manuscript** to generate a submission-ready `.docx` formatted to standard novel submission guidelines (powered by a zero-dependency Python OOXML builder in [`python/docexport.py`](python/docexport.py)):

<div align="center">
<img src="docs/screenshots/04-manuscript-docx-publisher.png" alt="Standard Novel Manuscript DOCX Publisher modal showing live filename and running header preview" width="84%" />
</div>

| Specification | Automatic Formatting Applied |
|---|---|
| **Filename** | `Lastname_SHORT_TITLE_YYYY-MM-DD.docx` (saved to gitignored `Exports/` & downloaded) |
| **Page Setup** | US Letter (`8.5" × 11"`), exact `1"` margins on all four sides |
| **Typography & Spacing** | `12pt` **Times New Roman**, pure black (`#000000`), double-spaced (`480` twips), single space after sentence punctuation |
| **Paragraphs** | Left-aligned (never full-justified), `0.5"` (`720` twips) first-line indents via OOXML paragraph formatting, zero extra blank lines between standard paragraphs, leading manual tabs stripped |
| **Title Page** | Dedicated Section 1 with **no header and no page number**: top-left author contact details + optional literary agent info, top-right approximate word count (rounded to nearest thousand) + genre/category, centered ALL-CAPS title + `by` + pen name |
| **Running Header** | Section 2 right-aligned `LASTNAME / SHORT TITLE / Page #` in ALL CAPS (`12pt` Times New Roman), dynamic Word `PAGE` field restarting at **Page 1** on Chapter 1 |
| **Chapters, Scenes & Ending** | Fresh page per chapter (`ChapterHeading` dropped down from top margin), centered `#` or `* * *` scene breaks, italics preserved (no underlines), centered `The End` (or `END`) after the final line |

Standard exports to `.docx`, `.pdf`, `.odt`, `.rtf`, `.md`, and `.txt` are also included.

---

## 🍎 macOS Setup & Quick Start

### Option A: Download the Native macOS App (`.dmg`) — Recommended

Download the pre-packaged **Zoadra Docuwriter.app** desktop wrapper (Electron + embedded server + precompiled universal Touch ID binary — **no Node.js or Xcode Command Line Tools required**) from the **[GitHub Releases page](https://github.com/zoadrazorro/zoadra-docuwriter/releases/latest)**:

- **Apple Silicon Macs (M1 / M2 / M3 / M4):** `Zoadra-Docuwriter-1.1.1-arm64.dmg`
- **Intel Macs (Touch Bar / Touch ID):** `Zoadra-Docuwriter-1.1.1-x64.dmg`

1. Open the `.dmg` and drag **Zoadra Docuwriter.app** into **Applications**.
2. **First launch (unsigned open-source build):** Because this open-source app is not signed with a paid Apple Developer ID notarization certificate, macOS Gatekeeper may block the first launch. Either **Right-click → Open** on `Zoadra Docuwriter.app`, or clear the download quarantine flag once in Terminal:
   ```bash
   xattr -cr "/Applications/Zoadra Docuwriter.app"
   ```
   If macOS still says the app **"is damaged and can't be opened"**, its signature is broken rather than the app itself. Re-sign it locally with an ad-hoc signature (the `-`), then open it again:
   ```bash
   codesign --force --deep --sign - "/Applications/Zoadra Docuwriter.app"
   ```
3. Launch **Zoadra Docuwriter** from Applications — the First-Run Touch ID setup dialog opens automatically. *(Git & Python 3 are still used for version control and Manuscript DOCX export; both are standard on macOS or installed automatically on first use.)*
4. **Recommended:** install [Secretive](https://github.com/maxgoedjen/secretive) for hardware-backed signing with an Apple Secure Enclave key. It is a separate app; see [Set Up Secretive](#3-set-up-secretive-apple-secure-enclave-signing-key--recommended).

---

### Option B: Run or Build from Source (macOS)

#### Prerequisites (macOS)

Runs on **any Apple Silicon or Intel Mac with macOS Touch ID** (macOS 13+ recommended):

| Requirement | Minimum | Check Command |
|---|---|---|
| **macOS + Touch ID** | macOS 13+ with enrolled Touch ID | `bioutil -r` |
| **Xcode Command Line Tools** | Provides `swiftc` for [`native/touchid.swift`](native/touchid.swift) & `git` | `xcode-select --install` |
| **Node.js & npm** | Node.js `20+` | `node -v` |
| **Python 3** | Python `3.9+` (stdlib only, no `pip` installs needed) | `python3 --version` |
| **Git** | Git `2.34+` (required for native `gpg.format = ssh` signing) | `git --version` |
| **GitHub CLI (`gh`)** *(optional)* | Enables one-click private repo creation & Signing Key registration | `brew install gh && gh auth login` |
| **[Secretive](https://github.com/maxgoedjen/secretive)** *(recommended)* | Holds your signing key in the Mac's Secure Enclave and asks for Touch ID on every signature. Must be running whenever you commit. | `brew install --cask secretive` |
| **OpenSSH** | `8.2+` (`ssh-keygen -Y sign` through an agent; macOS ships a newer version) | `ssh -V` |

#### 1. Clone, Install, Build & Launch

```bash
# Clone the public tool repository
git clone https://github.com/zoadrazorro/zoadra-docuwriter.git
cd zoadra-docuwriter

# Install dependencies and build the production React UI
npm install
npm run build

# Launch as a local web app (http://localhost:4848)
npm start

# Or launch directly in the Electron desktop window
npm run electron

# Or build your own macOS .dmg installers (outputs to release/)
npm run dist:mac
```

> Use `npm run serve` (`node server/index.js --no-open`) to start the server without automatically opening a browser tab.

### 2. First-Run Touch ID & Backup Fallback Setup

On first launch at `http://localhost:4848`, the **First-Run Physical Author Presence** dialog opens automatically:

1. Confirm **`✓ macOS Touch ID detected and ready on this Mac`**.
2. Click **👆 Test Touch ID Now** to verify the native macOS biometric sheet.
3. Keep **Require Touch ID fingerprint on every commit** enabled.
4. Select your emergency fallback in case your Touch ID scanner ever fails:
   - **macOS Lock Screen Password (Recommended)** — verified natively by Apple `LocalAuthentication` only when you explicitly trigger the scanner fallback; Docuwriter never sees or stores your Mac password.
   - **Custom Docuwriter Backup Password** — stored locally outside all repositories as a salted `scrypt` hash in `~/.zoadra-docuwriter/config.json`.

### 3. Set Up Secretive (Apple Secure Enclave Signing Key) — Recommended

[Secretive](https://github.com/maxgoedjen/secretive) keeps your signing key inside the Mac's Secure Enclave chip. The private key can never be copied off the Mac, and with **Require Authentication** turned on, the chip will not sign anything without your Touch ID (or Mac password), even from Terminal. This is the only way to earn the `🛡️ Hardware Touch ID` badge.

1. **Install and open Secretive:** `brew install --cask secretive`, or download it from its [GitHub releases](https://github.com/maxgoedjen/secretive/releases). Follow its first-run setup so its SecretAgent is running. You do **not** need to add Secretive to your shell's `SSH_AUTH_SOCK`; Docuwriter points `git` at Secretive's agent itself.
2. **Create a key with Require Authentication turned on.** In Secretive click **+**, name the key (for example `WritingSecret`) and choose to require authentication (Touch ID or password) every time it is used.
   > **⚠ Important:** Secretive sets this rule when the key is created, and it cannot be changed later. If an existing key signs without asking for Touch ID, create a new key.
3. **Check it from Terminal (optional).** The first command lists Secretive's public keys and never prompts. The second signs a throwaway message: a Touch ID prompt should appear before it prints a signature.
   ```bash
   SSH_AUTH_SOCK=~/Library/Containers/com.maxgoedjen.Secretive.SecretAgent/Data/socket.ssh ssh-add -L

   echo test | SSH_AUTH_SOCK=~/Library/Containers/com.maxgoedjen.Secretive.SecretAgent/Data/socket.ssh \
     ssh-keygen -Y sign -n test -f ~/.zoadra-docuwriter/secretive-keys/<your-key>.pub
   ```
   (`~/.zoadra-docuwriter/secretive-keys/` is filled in the first time Docuwriter scans for keys; see [Enable SSH Commit Signing](#4-enable-ssh-commit-signing-github-verified-badge).)
4. **Keep Secretive running whenever you commit.** If it is closed, Docuwriter blocks the commit and asks you to open Secretive. If you cancel the Touch ID prompt, nothing is committed.

**How Docuwriter talks to Secretive**

- macOS (Sonoma and later) blocks apps from reading another app's `~/Library/Containers` folder without Full Disk Access, so Docuwriter does **not** read Secretive's `PublicKeys/` folder. It asks Secretive's running agent for its public keys (`ssh-add -L` on `socket.ssh`), which needs no extra permissions and shows no prompt.
- Each public key is copied to `~/.zoadra-docuwriter/secretive-keys/<label>-<sha8>.pub` so `git`, `ssh-keygen` and `gh` can read it. Only public keys are copied; the private key never leaves the Secure Enclave.
- **Anti-spoofing:** a key in that folder only counts as hardware-backed while Secretive's agent is actually serving the same key. Before stamping `Author-Presence: Hardware-Biometric-Key` on a commit, Docuwriter checks this again. A software `.pub` dropped into the folder is rejected.

> [!NOTE]
> **Secure Enclave keys cannot be backed up.** If you replace or wipe your Mac, create a new key in Secretive and switch to it. Keep the old key's line in each manuscript's `./allowed_signers` and keep the old key registered on GitHub, so commits it signed still verify.

### 4. Enable SSH Commit Signing (GitHub `Verified` Badge)

> [!CAUTION]
> **Your private SSH key never enters any repository.** Never copy a private key into `zoadra-docuwriter`, a manuscript folder, or `.env`. Docuwriter enforces `.pub`-only paths in code (`validatePublicKeyPath`) and keeps private keys strictly inside `~/.ssh/` (`chmod 600`) or Apple's Secure Enclave ([Secretive](https://github.com/maxgoedjen/secretive)).

1. Open **⚙ Local Settings** on the Manuscripts Lobby (or **Git → Setup** inside any manuscript).
2. Choose your signing key. With Secretive open, the panel shows **✓ Secretive connected — N Secure Enclave key(s) detected** and a one-click **🛡️ Switch to Secretive Key** button. Click **↻ Rescan Keys** after adding a key in Secretive. You can also pick an existing `~/.ssh/*.pub` key, or click **＋ Generate Signing Key** to create a dedicated Ed25519 key in `~/.ssh/`.
   - If your existing key uses a macOS Keychain passphrase (`ssh-add --apple-use-keychain ~/.ssh/id_ed25519`), Docuwriter automatically runs `ssh-add --apple-load-keychain` on macOS before signed commits so it stays unlocked across reboots.
3. Register the **public** `.pub` key on GitHub as a **Signing Key** *(GitHub separates Authentication Keys from Signing Keys)*:
   - Click **Copy .pub** → **GitHub → Settings → SSH and GPG keys → New SSH key → Key type: `Signing Key`** → paste; *or*
   - Run `gh auth refresh -h github.com -s admin:ssh_signing_key` once, then click **Register .pub as GitHub Signing Key** in Docuwriter.
   - Or from Terminal: `gh ssh-key add <key>.pub --type signing --title "WritingSecret (Secure Enclave)"`.
4. **Use a commit email that belongs to your GitHub account.** GitHub only verifies a signature when the commit's author email is a verified email on your account. The private noreply address (`<id>+<username>@users.noreply.github.com`, shown in **GitHub → Settings → Emails**) always qualifies.

#### Verify Your Keys with GitHub

After registering, check that GitHub recognizes the key and that your pushed commits show **Verified**:

```bash
# 1. List the Signing Keys on your GitHub account (needs the admin:ssh_signing_key scope from above)
gh api user/ssh_signing_keys --jq '.[] | "\(.title)  \(.key[0:40])…"'

# 2. Print your key's fingerprint and compare it with the one under
#    GitHub → Settings → SSH and GPG keys → Signing keys
ssh-keygen -lf ~/.zoadra-docuwriter/secretive-keys/<your-key>.pub

# 3. In a manuscript repo, show which key signed each commit (%GK) and whether it verifies locally (%G?)
git log --format='%h %G? %GK %s'

# 4. After pushing, ask GitHub whether a commit is verified (replace OWNER/REPO)
gh api repos/OWNER/REPO/commits/$(git rev-parse HEAD) --jq '.commit.verification | {verified, reason}'
```

| What you see | Meaning | Fix |
|---|---|---|
| `%G?` = `G` | Good signature from a key listed in `./allowed_signers` | — |
| `%G?` = `U` | Good signature, but that key is not in `./allowed_signers` (for example, an older key) | Add the key's line to `./allowed_signers` and commit it |
| `"verified": true`, `"reason": "valid"` | GitHub shows the green **Verified** badge | — |
| `"reason": "unknown_key"` | The signing key is not registered on your account as a **Signing Key** | Register it (step 3). Commits already pushed update once the key is added |
| `"reason": "unverified_email"` / `"bad_email"` | The commit email is not a verified email on your account | Use your noreply address (step 4) |

> [!TIP]
> If you switch keys (for example, from a `~/.ssh/` key to Secretive), **leave the old key registered on GitHub** and in `./allowed_signers`. Removing it turns the older commits back to **Unverified**.

### 5. Start Writing & Pushing to Private Manuscript Repos

<div align="center">
<img src="docs/screenshots/05-manuscripts-lobby.png" alt="Zoadra Docuwriter Manuscripts Lobby displaying manuscript cards with 7-stage progress bars and Git status badges" width="90%" />
</div>

1. Click **＋ New Manuscript** — Docuwriter creates `~/Documents/ZoadraDocuwriter/Manuscripts/<Title>`, initializes a standalone Git repo on `main`, generates a clean `.gitignore` (excluding `.snapshots/`, `.trash/`, and `Exports/`), and enables your default SSH signing + Touch ID settings.
2. In the studio's **Git → Setup** tab, click **🔒 Create Private Repo & Push** (strictly enforces `gh repo create --private`, never public) or paste any private Git remote URL.
3. In **Git → Changes**, enable **Timed auto-commit (`Every 5 min`)** and **Auto-push to private remote** to continuously notarize your Touch-ID-verified, SSH-signed drafting history on GitHub.

### 6. Optional External Local Wiki Hook (Left Sidebar)

If you maintain a separate local worldbuilding wiki (default `http://localhost:4747`), enable the **External Local Wiki Hook** in **⚙ Local Settings**:

- Connects solely over local loopback HTTP (`server/wikiProxy.js`) — your wiki data is never bundled, imported, or committed into either `zoadra-docuwriter` or your manuscript repositories.
- Organically matches plain prose mentions near your cursor and surfaces read-only reference cards in the left sidebar **without ever inserting `[[wiki links]]` or wiki markup into your `.md` files**.
- Works 100% standalone when no wiki is running.

---

## 💻 Developer Guide & Architecture

### Strict Three-Way Isolation Model

```mermaid
flowchart LR
  subgraph Public["Public Repo: zoadra-docuwriter (MIT)"]
    UI["React + TipTap + Tailwind UI"]
    SRV["Express Server (:4848)"]
    PY["Stdlib Python Exporter (Manuscript DOCX)"]
    TID["native/touchid.swift (LocalAuthentication)"]
  end

  subgraph LocalCfg["Local Machine Only (~/.zoadra-docuwriter/)"]
    CFG["config.json (paths, pen name, .pub path, scrypt hash)"]
    AS["allowed_signers & compiled bin/touchid-auth"]
    SSH["~/.ssh/ or Apple Secure Enclave (Private Key — NEVER leaves Mac)"]
  end

  subgraph Private["Private Per-Manuscript Git Repo (~/Documents/ZoadraDocuwriter/Manuscripts/<Title>)"]
    MD["1 Inspiration/ ... 7 Final Manuscript/*.md (Pure Prose)"]
    GIT[".git/ (Signed Commits + Touch ID & Telemetry Trailers)"]
    IGN[".gitignore (.snapshots/, .trash/, Exports/)"]
  end

  subgraph External["Optional External Wiki (Local Loopback Only)"]
    WIKI["http://localhost:4747 (Read-Only Mention Lookup)"]
  end

  UI --> SRV
  SRV --> PY
  SRV --> TID
  SRV -. reads/writes .-> CFG
  SRV -. verifies .-> AS
  TID -. macOS Biometrics .-> SSH
  SRV --> MD
  SRV --> GIT
  SRV -. optional loopback proxy .-> WIKI
```

### Repository Layout

| Path | Purpose |
|---|---|
| [`electron/main.js`](electron/main.js) | Native macOS Electron wrapper embedding the local Express server inside `Zoadra Docuwriter.app` |
| [`scripts/build-macos-helpers.sh`](scripts/build-macos-helpers.sh) | Builds the universal (`arm64` + `x86_64`) Touch ID helper bundled into `.dmg` releases |
| [`build/icon.icns`](build/icon.icns) | macOS Dock & DMG application icon |
| [`native/touchid.swift`](native/touchid.swift) | Zero-dependency macOS `LocalAuthentication` Touch ID gate (`--check`, `--reason`, `--allow-passcode`) |
| [`server/index.js`](server/index.js) | Express API server (`:4848`), static `dist/` hosting, and route wiring |
| [`server/config.js`](server/config.js) | User-local `~/.zoadra-docuwriter/config.json` loader/writer (keeps personal settings out of git) |
| [`server/writer.js`](server/writer.js) | Manuscript lifecycle, 7-stage folder tree, snapshots, Python exporter bridge, and `Lastname_TITLE_DATE.docx` naming |
| [`server/markdownDoc.js`](server/markdownDoc.js) | Lossless TipTap HTML ↔ clean pure-prose Markdown + YAML frontmatter serializer (strips any wiki markup) |
| [`server/git.js`](server/git.js) | Per-manuscript Git engine (`execFile`), line-by-line diffs, SSH signing, Secretive agent discovery and live-key checks, `--private` GitHub creation, and telemetry trailers |
| [`server/touchid.js`](server/touchid.js) | On-demand `swiftc` compiler, macOS Touch ID verifier, and salted `scrypt` backup password validator |
| [`server/wikiProxy.js`](server/wikiProxy.js) | Optional local loopback HTTP proxy for an external reference wiki with graceful offline fallback |
| [`python/docexport.py`](python/docexport.py) | Stdlib Python exporter supporting `manuscript-docx`, `docx`, `pdf`, `odt`, `rtf`, `md`, and `txt` |
| [`src/components/`](src/components/) | React + TipTap studio (`WriteSplash`, `WriteStudio`, `DocEditor`, `GitPanel`, `SecretiveStatus`, `ProjectBrowser`, `Inspector`, `WikiColumn`) |
| [`scripts/verify-secretive.mjs`](scripts/verify-secretive.mjs) | `npm run verify:secretive`: tests Secretive discovery, ECDSA P-384 signing through a mirrored key, spoofed-key rejection and error messages against a stand-in agent (never touches your real Secretive keys) |

### Local Development Workflow

Run backend and Vite HMR side by side (ports `:4848` and `:5175` avoid colliding with external wikis on `:4747`/`:5173`):

```bash
# Terminal 1: Express backend on http://127.0.0.1:4848
npm run serve

# Terminal 2: Vite dev server on http://127.0.0.1:5175 (proxies /api -> :4848)
npm run dev
```

Test Secretive signing support (runs against a throwaway home folder and a stand-in agent, so there are no Touch ID prompts):

```bash
npm run verify:secretive
```

Build production assets before starting with `npm start`:

```bash
npm run build
```

### CLI Flags & Environment Variables

| CLI Flag | Env Variable | Default | Description |
|---|---|---|---|
| `--port <n>` | `PORT` | `4848` | Local HTTP port |
| `--host <ip>` / `--lan` | `HOST` | `127.0.0.1` | Bind address (`--lan` binds `0.0.0.0`) |
| `--manuscripts <dir>` | `ZOADRA_MANUSCRIPTS_DIR` | `~/Documents/ZoadraDocuwriter/Manuscripts` | Root directory containing per-manuscript private Git repos |
| `--wiki <url>` | `ZOADRA_WIKI_URL` | `http://localhost:4747` | Optional external local wiki URL |
| `--python <bin>` | `ZOADRA_PYTHON` | `python3` | Python 3 binary used for DOCX/PDF/ODT/RTF export |
| `--no-open` | — | `false` | Start server without auto-opening browser |

<details>
<summary><strong>REST API Reference (click to expand)</strong></summary>

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/config` | `GET`, `PUT` | Read/update local `~/.zoadra-docuwriter/config.json` (never exposes password hash) |
| `/api/presence/status` | `GET` | Check macOS Touch ID hardware availability & fallback config |
| `/api/presence/test` | `POST` | Trigger a live Touch ID (or fallback) verification test |
| `/api/write/projects` | `GET`, `POST` | List manuscripts (with Git status) or create manuscript + auto-`git init` |
| `/api/write/project` | `PUT` | Update manuscript metadata, submission info, auto-commit, auto-push, Touch ID toggle |
| `/api/write/tree` | `GET` | Fetch 7-stage folder tree & word counts |
| `/api/write/doc` | `GET`, `POST`, `PUT` | Read, create, or save pure-prose `.md` scene documents |
| `/api/write/folder`, `/move`, `/item` | `POST`, `DELETE` | Create subfolders, move/rename scenes, or trash to `.trash/` |
| `/api/write/snapshots`, `/snapshot` | `GET` | List and inspect gitignored `.snapshots/` point-in-time backups |
| `/api/write/export`, `/compile` | `POST` | Export single scene or compile folder to `manuscript-docx`, `docx`, `pdf`, `odt`, `rtf`, `md`, `txt` |
| `/api/git/status`, `/init`, `/identity` | `GET`, `POST` | Repo branch, working tree, signing status, GitHub CLI readiness, and local Git identity |
| `/api/git/diff`, `/stage`, `/unstage` | `GET`, `POST` | Line-by-line unified diffs (including untracked `.md`) and file staging |
| `/api/git/commit`, `/log` | `POST`, `GET` | Touch-ID-gated, SSH-signed commit with telemetry trailers + audit log & commit patches |
| `/api/git/remote`, `/push`, `/github-private` | `POST` | Link private remote, push history, or create a strictly `--private` GitHub repository |
| `/api/git/ssh-keys`, `/ssh-keygen`, `/ssh-register-github`, `/signing` | `GET`, `POST` | List `.pub` keys (`~/.ssh/` + live Secretive agent) with `secretive: { installed, agentRunning, keyCount }`, generate Ed25519 key, register GitHub Signing Key, configure repo signing |
| `/api/wiki/*` | `GET`, `POST` | Optional loopback proxy to an external local wiki (`/status`, `/pages`, `/page`, `/media-list`, `/media/*`, `/publish`) |

</details>

---

## 🔒 Security & Privacy Safeguards

- **DNS-rebinding & cross-origin protection:** The local Express server enforces a strict `Host` header allowlist (`localhost` / `127.0.0.1` / `[::1]`) and blocks cross-origin mutating requests (`POST`/`PUT`/`PATCH`/`DELETE`), preventing malicious websites from calling `/api/config` or altering Touch ID settings.
- **No private secrets in repositories:** SSH private keys stay strictly in Apple Secure Enclave (Secretive) or `~/.ssh/` (`0600`); generated software keys require an 8+ character passphrase. Backup password hashes (salted `scrypt`) and local paths live solely in `~/.zoadra-docuwriter/config.json`.
- **Live hardware-key check:** A Secretive key only counts as hardware-backed while Secretive's own agent serves that exact key, and Docuwriter re-checks this before every hardware-signed commit. Copying a software `.pub` into `~/.zoadra-docuwriter/secretive-keys/` cannot earn the `🛡️ Hardware Touch ID` badge.
- **Private-by-construction manuscript remotes:** `createPrivateGithubRepo` in [`server/git.js`](server/git.js) hard-codes `--private` and never creates public manuscript repositories.
- **No keylogging:** Drafting telemetry (`Keystrokes`, `Backspaces`, `Pasted-Chars`, `Dropped-Chars`, `Active-Minutes`) records numeric counts only and stays strictly inside your own private manuscript Git commits (cross-checked on the server against actual staged `.md` diffs).
- **Zero wiki leakage:** Auditable `.md` storage strips all wiki link syntax and external wiki media URLs automatically.

---

## 📜 License

MIT © 2026 **Zoadra J. Zorro** — see [`LICENSE`](LICENSE).
