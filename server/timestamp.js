// Independent RFC 3161 Cryptographic Timestamping (FreeTSA / DigiCert TSA).
// Stamps the exact raw Git commit object (tree + parent + gpgsig + trailers) and stores
// the verifiable .tsr token in Git Notes (refs/notes/rfc3161) without altering the commit hash.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const DEFAULT_TSAS = [
  'https://freetsa.org/tsr',
  'http://timestamp.digicert.com',
];

function runExec(bin, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
      });
    });
  });
}

// Build a minimal, standards-compliant RFC 3161 TimeStampReq (version=1, SHA-256, certReq=true) in pure DER.
export function buildRfc3161Query(payloadBytes) {
  const digest = crypto.createHash('sha256').update(payloadBytes).digest();
  const der = Buffer.concat([
    Buffer.from('30390201013031300d060960864801650304020105000420', 'hex'),
    digest,
    Buffer.from('0101ff', 'hex'),
  ]);
  return { der, sha256: digest.toString('hex') };
}

async function inspectTsrWithOpenssl(tsrBytes) {
  const tmpFile = path.join(os.tmpdir(), `zdoc-tsr-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tsr`);
  try {
    fs.writeFileSync(tmpFile, tsrBytes);
    const opensslBin = fs.existsSync('/usr/bin/openssl') ? '/usr/bin/openssl' : 'openssl';
    const res = await runExec(opensslBin, ['ts', '-reply', '-in', tmpFile, '-text'], 10000);
    if (!res.ok) return { valid: false, error: res.stderr || 'openssl could not parse TSR' };
    const granted = /Status:\s*Granted/i.test(res.stdout);
    const tm = /Time stamp:\s*(.+)/i.exec(res.stdout);
    const tsaName = /TSA:\s*(.+)/i.exec(res.stdout);
    return {
      valid: granted,
      genTime: tm ? tm[1].trim() : '',
      tsaName: tsaName ? tsaName[1].trim() : '',
      text: res.stdout,
    };
  } finally {
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  }
}

export async function requestRfc3161Timestamp(payloadBytes, preferredUrl = '') {
  const { der, sha256 } = buildRfc3161Query(payloadBytes);
  const urls = preferredUrl ? [preferredUrl, ...DEFAULT_TSAS.filter((u) => u !== preferredUrl)] : DEFAULT_TSAS;
  let lastError = 'No RFC 3161 TSA reachable.';

  for (const url of urls) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/timestamp-query',
          Accept: 'application/timestamp-reply',
        },
        body: der,
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        lastError = `TSA ${url} returned HTTP ${res.status}`;
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 64) {
        lastError = `TSA ${url} returned empty response`;
        continue;
      }
      const parsed = await inspectTsrWithOpenssl(buf);
      if (!parsed.valid) {
        lastError = `TSA ${url} did not grant timestamp (${parsed.error || 'denied'})`;
        continue;
      }
      const b64 = buf.toString('base64').replace(/(.{64})/g, '$1\n').trim();
      const noteText = [
        `RFC3161-TSA: ${url}`,
        'RFC3161-Target: git-commit-object-sha256',
        `RFC3161-SHA256: ${sha256}`,
        ...(parsed.genTime ? [`RFC3161-Time: ${parsed.genTime}`] : []),
        '-----BEGIN RFC3161 TIMESTAMP RESPONSE-----',
        b64,
        '-----END RFC3161 TIMESTAMP RESPONSE-----',
      ].join('\n');

      return {
        ok: true,
        tsaUrl: url,
        sha256,
        genTime: parsed.genTime,
        noteText,
      };
    } catch (e) {
      clearTimeout(timer);
      lastError = `${url}: ${e.name === 'AbortError' ? 'timeout' : e.message}`;
    }
  }
  return { ok: false, error: lastError };
}

export function parseRfc3161Note(noteText) {
  if (!noteText || !noteText.includes('BEGIN RFC3161 TIMESTAMP RESPONSE')) return null;
  const get = (k) => {
    const m = new RegExp(`^${k}:\\s*(.+)$`, 'm').exec(noteText);
    return m ? m[1].trim() : '';
  };
  return {
    tsaUrl: get('RFC3161-TSA'),
    sha256: get('RFC3161-SHA256'),
    genTime: get('RFC3161-Time'),
  };
}
