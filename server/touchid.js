// macOS Touch ID biometric gate + salted scrypt Backup Author Password failsafe.
// Source for the Touch ID helper lives in native/touchid.swift (zero dependencies, fully auditable).
// Compiled binary is cached locally in ~/.zoadra-docuwriter/bin/touchid-auth (outside all repos).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { UNPACKED_APP_DIR, USER_CONFIG_DIR } from './config.js';

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

const BUNDLED_BIN = path.join(UNPACKED_APP_DIR, 'native', 'bin', 'touchid-auth');
const SWIFT_SRC = path.join(UNPACKED_APP_DIR, 'native', 'touchid.swift');
const BIN_DIR = path.join(USER_CONFIG_DIR, 'bin');
const BIN_PATH = path.join(BIN_DIR, 'touchid-auth');

let compilePromise = null;

function runExec(bin, args, timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        code: err?.code ?? 0,
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim(),
        err,
      });
    });
  });
}

// ---------- Salted scrypt Backup Password (never stored plaintext, never inside any repo) ----------
export function hashBackupPassword(password) {
  const pw = String(password || '');
  if (pw.length < 8) {
    throw httpError(400, 'Backup password must be at least 8 characters long.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyBackupPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(String(password || ''), salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// ---------- Native macOS Touch ID Binary Compilation & Invocation ----------
export async function ensureTouchIdBinary() {
  if (process.platform !== 'darwin') {
    return { ready: false, reason: 'Touch ID is supported on macOS only.' };
  }
  // Prefer precompiled universal binary bundled inside the macOS .app (requires zero Xcode CLI tools).
  if (fs.existsSync(BUNDLED_BIN)) {
    try { fs.chmodSync(BUNDLED_BIN, 0o755); } catch { /* read-only bundle ok */ }
    return { ready: true, binPath: BUNDLED_BIN };
  }
  if (!fs.existsSync(SWIFT_SRC)) {
    return { ready: false, reason: 'native/touchid.swift source file not found.' };
  }
  let needsBuild = !fs.existsSync(BIN_PATH);
  if (!needsBuild) {
    try {
      const srcStat = fs.statSync(SWIFT_SRC);
      const binStat = fs.statSync(BIN_PATH);
      if (srcStat.mtimeMs > binStat.mtimeMs) needsBuild = true;
    } catch {
      needsBuild = true;
    }
  }
  if (!needsBuild) return { ready: true, binPath: BIN_PATH };

  if (!compilePromise) {
    compilePromise = (async () => {
      fs.mkdirSync(BIN_DIR, { recursive: true });
      const res = await runExec('swiftc', ['-O', '-framework', 'LocalAuthentication', '-o', BIN_PATH, SWIFT_SRC], 60000);
      if (!res.ok) {
        return { ready: false, reason: res.stderr || res.stdout || 'Failed to compile native/touchid.swift with swiftc.' };
      }
      return { ready: true, binPath: BIN_PATH };
    })().finally(() => {
      compilePromise = null;
    });
  }
  return compilePromise;
}

export async function checkTouchIdStatus() {
  if (process.platform !== 'darwin') {
    return {
      platform: process.platform,
      available: false,
      biometry: 'none',
      reason: 'Touch ID is available on macOS; Backup Author Password works on all platforms.',
    };
  }
  const built = await ensureTouchIdBinary();
  if (!built.ready) {
    return { platform: 'darwin', available: false, biometry: 'none', reason: built.reason };
  }
  const res = await runExec(built.binPath, ['--check'], 10000);
  try {
    const parsed = JSON.parse(res.stdout);
    return {
      platform: 'darwin',
      available: Boolean(parsed.available),
      biometry: parsed.biometry || 'none',
      reason: parsed.error || '',
    };
  } catch {
    return {
      platform: 'darwin',
      available: false,
      biometry: 'none',
      reason: res.stderr || res.stdout || 'Unable to check macOS Touch ID status.',
    };
  }
}

export async function verifyTouchId(reason, { allowPasscode = false } = {}) {
  const built = await ensureTouchIdBinary();
  if (!built.ready) {
    throw httpError(400, built.reason || 'Touch ID helper is unavailable.', { code: 'TOUCHID_UNAVAILABLE' });
  }
  const promptReason = String(reason || 'Confirm physical author presence to sign this manuscript commit').slice(0, 160);
  const args = ['--reason', promptReason, ...(allowPasscode ? ['--allow-passcode'] : [])];
  const res = await runExec(built.binPath, args, 70000);
  let parsed = null;
  try { parsed = JSON.parse(res.stdout); } catch { /* non-json */ }
  if (res.ok && parsed?.ok) {
    return {
      ok: true,
      method: allowPasscode ? 'macos-passcode' : 'touchid',
      biometry: parsed.biometry || 'touchID',
    };
  }
  const errMsg = parsed?.error || res.stderr || 'Touch ID verification cancelled or failed.';
  throw httpError(401, errMsg, { code: allowPasscode ? 'PASSCODE_FAILED' : 'TOUCHID_FAILED' });
}

export async function verifyAuthorPresence({
  requireTouchId,
  fallbackMode = 'macos-passcode',
  useFallback = false,
  backupPassword = '',
  storedHash = '',
  reason = '',
}) {
  if (!requireTouchId) {
    return { verified: false, method: 'none', trailer: '' };
  }
  // Explicit emergency fallback (e.g. if Touch ID sensor is unavailable/broken)
  if (useFallback || (backupPassword !== undefined && backupPassword !== null && String(backupPassword) !== '')) {
    if (fallbackMode === 'custom-password' || String(backupPassword || '')) {
      if (!storedHash) {
        throw httpError(400, 'No custom backup password is configured yet. Set one in Author Presence Settings or switch fallback to macOS Lock Screen Password.', { code: 'NO_BACKUP_PASSWORD' });
      }
      if (!verifyBackupPassword(String(backupPassword || ''), storedHash)) {
        throw httpError(401, 'Incorrect backup author password.', { code: 'BACKUP_PASSWORD_INVALID' });
      }
      return {
        verified: true,
        method: 'backup-password',
        trailer: 'Author-Presence: Backup-Password (Touch-ID hardware fallback)',
      };
    }
    if (fallbackMode === 'none') {
      throw httpError(401, 'Emergency fallback is disabled — Touch ID fingerprint is strictly required.', { code: 'FALLBACK_DISABLED' });
    }
    // Default macOS Lock Screen Password fallback (verified natively by Apple LocalAuthentication — never stored by Docuwriter)
    await verifyTouchId(`${reason} (macOS lock screen fallback)`, { allowPasscode: true });
    return {
      verified: true,
      method: 'macos-passcode',
      trailer: 'Author-Presence: macOS-Passcode (Touch-ID hardware fallback)',
    };
  }
  // Standard path: strictly Touch ID biometric fingerprint ONLY (no password button, zero reuse window)
  const res = await verifyTouchId(reason, { allowPasscode: false });
  return {
    verified: true,
    method: 'touchid',
    biometry: res.biometry,
    trailer: 'Author-Presence: macOS-Touch-ID (biometric-only)',
  };
}
