#!/usr/bin/env node
// Verifies Secretive (Apple Secure Enclave) signing support without touching the real Secretive app.
//
// The script re-runs itself under a throwaway HOME, then starts a stand-in OpenSSH agent at the exact
// path where Secretive's agent socket lives (~/Library/Containers/com.maxgoedjen.Secretive.SecretAgent/
// Data/socket.ssh). It loads an ECDSA P-384 key into that agent and deletes the private key from disk, so
// the key can be used only through the agent, the same way a Secure Enclave key is. No Touch ID prompts.
//
// It covers:
//   1. Key discovery through the agent socket and the readable secretive-keys/ mirror
//   2. ECDSA-384 commit signing through the mirrored .pub, verified as G against ./allowed_signers
//   3. Anti-spoofing: a software .pub dropped into secretive-keys/ is rejected as a hardware key
//   4. GET /api/git/ssh-keys inventory from the live server
//   5. Clear errors when the signature is refused (Touch ID cancelled) and when Secretive is closed
//
// Usage: node scripts/verify-secretive.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SELF = fileURLToPath(import.meta.url);

if (!process.env.ZDOC_VERIFY_SECRETIVE_CHILD) {
  // Short path under /tmp: Unix socket paths are limited to 104 bytes on macOS.
  const fakeHome = fs.mkdtempSync('/tmp/zdv-');
  const r = spawnSync(process.execPath, [SELF], {
    stdio: 'inherit',
    env: { ...process.env, HOME: fakeHome, ZDOC_VERIFY_SECRETIVE_CHILD: '1', SSH_AUTH_SOCK: '' },
  });
  fs.rmSync(fakeHome, { recursive: true, force: true });
  process.exit(r.status ?? 1);
}

const HOME = os.homedir();
assert.notEqual(HOME, os.userInfo().homedir, 'Refusing to run against the real home folder');

const git = await import(path.join(REPO, 'server', 'git.js'));
const {
  getSshKeyInventory, validatePublicKeyPath, verifyLiveHardwareKey, setRepoSigning,
  getRepoSigningStatus, commitChanges, commitLog, isSecretiveKeyPath, SECRETIVE_MIRROR_DIR,
} = git;

const SECRETIVE_DATA = path.join(HOME, 'Library', 'Containers', 'com.maxgoedjen.Secretive.SecretAgent', 'Data');
const SOCK = path.join(SECRETIVE_DATA, 'socket.ssh');
const EMAIL = 'verify-author@example.invalid';
let agentPid = '';

function startAgent() {
  fs.mkdirSync(SECRETIVE_DATA, { recursive: true });
  fs.rmSync(SOCK, { force: true });
  // SSH_ASKPASS=/usr/bin/false makes confirm-required keys (ssh-add -c) refuse, like a cancelled Touch ID.
  const out = execFileSync('ssh-agent', ['-s', '-a', SOCK], {
    encoding: 'utf8',
    env: { ...process.env, SSH_ASKPASS: '/usr/bin/false', SSH_ASKPASS_REQUIRE: 'force', DISPLAY: ':0' },
  });
  agentPid = (out.match(/SSH_AGENT_PID=(\d+)/) || [])[1] || '';
  assert.ok(agentPid, 'stand-in agent started');
}
function stopAgent() {
  if (agentPid) {
    try { process.kill(Number(agentPid), 'SIGTERM'); } catch { /* gone */ }
    agentPid = '';
  }
  for (let i = 0; i < 50 && fs.existsSync(SOCK); i++) execFileSync('sleep', ['0.05']);
  fs.rmSync(SOCK, { force: true });
}
const agentEnv = () => ({ ...process.env, SSH_AUTH_SOCK: SOCK });

async function expectReject(promise, code, label) {
  try {
    await promise;
  } catch (e) {
    assert.equal(e.code, code, `${label}: expected ${code}, got ${e.code} (${e.message})`);
    return e;
  }
  assert.fail(`${label}: expected rejection with ${code}`);
}

const work = fs.mkdtempSync(path.join(HOME, 'work-'));
try {
  // ---------- set up an agent-only ECDSA-384 key ----------
  startAgent();
  const enclaveKey = path.join(work, 'enclave_p384');
  execFileSync('ssh-keygen', ['-q', '-t', 'ecdsa', '-b', '384', '-N', '', '-C', `237151600+writer@users.noreply.github.com`, '-f', enclaveKey]);
  execFileSync('ssh-add', ['-q', enclaveKey], { env: agentEnv(), stdio: 'ignore' });
  const enclaveLine = fs.readFileSync(`${enclaveKey}.pub`, 'utf8').trim();
  fs.rmSync(enclaveKey); // private key now lives only inside the agent
  fs.rmSync(`${enclaveKey}.pub`);

  // ---------- 1. discovery through the agent socket ----------
  console.log('[1/5] Discovering Secretive keys through the agent socket…');
  const inv = await getSshKeyInventory();
  assert.deepEqual(
    { installed: inv.secretive.installed, agentRunning: inv.secretive.agentRunning, keyCount: inv.secretive.keyCount },
    { installed: true, agentRunning: true, keyCount: 1 },
  );
  const sk = inv.keys.find((k) => k.source === 'secretive');
  assert.ok(sk, 'Secretive key listed');
  assert.match(path.basename(sk.pubPath), /^writer-[0-9a-f]{8}\.pub$/, 'mirror named <label>-<shortSha8>.pub');
  assert.equal(path.dirname(sk.pubPath), SECRETIVE_MIRROR_DIR);
  assert.equal(fs.readFileSync(sk.pubPath, 'utf8').trim(), enclaveLine, 'mirror holds the agent public key');
  assert.equal(sk.type, 'ecdsa-sha2-nistp384');
  assert.ok(sk.hasPrivate && sk.live && sk.hardwareBacked, 'live, usable, hardware tier');
  assert.ok(isSecretiveKeyPath(sk.pubPath) && isSecretiveKeyPath(path.join(SECRETIVE_DATA, 'PublicKeys', 'x.pub')));
  console.log(`  PASS: ${sk.name} mirrored to ${path.basename(sk.pubPath)}`);

  // ---------- 2. ECDSA-384 signing through the mirrored key ----------
  console.log('[2/5] Signing a commit with the mirrored ECDSA-384 key…');
  const repo = path.join(work, 'manuscript');
  fs.mkdirSync(repo);
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo });
  execFileSync('git', ['config', 'user.name', 'Verify Author'], { cwd: repo });
  execFileSync('git', ['config', 'user.email', EMAIL], { cwd: repo });
  await setRepoSigning(repo, { enabled: true, keyPath: sk.pubPath, email: EMAIL });
  const signing = await getRepoSigningStatus(repo);
  assert.equal(signing.sshReady, true);
  assert.equal(signing.keyProvider, 'secretive');
  assert.equal(signing.hardwareBacked, true, 'live agent confirms hardware tier');
  assert.equal(signing.hardwareError, '');
  assert.ok(fs.readFileSync(path.join(repo, 'allowed_signers'), 'utf8').includes(enclaveLine.split(' ').slice(0, 2).join(' ')));
  fs.writeFileSync(path.join(repo, 'chapter.md'), 'The lantern burned until dawn.\n');
  await verifyLiveHardwareKey(signing.keyPath); // what /api/git/commit runs before stamping
  const c = await commitChanges(repo, {
    message: 'Draft chapter', stageAll: true,
    presenceTrailer: `Author-Presence: Hardware-Biometric-Key (${signing.keyProviderLabel})`,
  });
  assert.equal(c.commit.sigStatus, 'G', 'commit verifies as G against ./allowed_signers');
  const verify = spawnSync('git', ['verify-commit', 'HEAD'], { cwd: repo, encoding: 'utf8' });
  assert.equal(verify.status, 0, verify.stderr);
  assert.match(verify.stderr, /Good "git" signature for verify-author@example\.invalid with ECDSA key/);
  const log = await commitLog(repo);
  assert.equal(log[0].presence, 'hardware-biometric', 'audit log shows the hardware badge');
  console.log('  PASS: Good "git" signature with ECDSA-384 through the agent; hardware badge shown');

  // ---------- 3. anti-spoofing ----------
  console.log('[3/5] Rejecting a software key dropped into secretive-keys/…');
  const fake = path.join(SECRETIVE_MIRROR_DIR, 'fake-deadbeef');
  execFileSync('ssh-keygen', ['-q', '-t', 'ecdsa', '-b', '384', '-N', '', '-C', 'spoof', '-f', fake]);
  await expectReject(validatePublicKeyPath(`${fake}.pub`), 'SECRETIVE_KEY_NOT_LIVE', 'validatePublicKeyPath');
  await expectReject(verifyLiveHardwareKey(`${fake}.pub`), 'SECRETIVE_KEY_NOT_LIVE', 'verifyLiveHardwareKey');
  await expectReject(setRepoSigning(repo, { enabled: true, keyPath: `${fake}.pub`, email: EMAIL }), 'SECRETIVE_KEY_NOT_LIVE', 'setRepoSigning');
  // Even if someone edits git config by hand, the status refuses the hardware tier.
  execFileSync('git', ['config', 'user.signingkey', `${fake}.pub`], { cwd: repo });
  const spoofed = await getRepoSigningStatus(repo);
  assert.equal(spoofed.hardwareBacked, false, 'spoofed key never reports hardware-backed');
  assert.match(spoofed.hardwareError, /not a key served by Secretive/);
  const inv2 = await getSshKeyInventory();
  assert.ok(!inv2.keys.some((k) => k.pubPath === `${fake}.pub`), 'spoofed .pub is not listed');
  execFileSync('git', ['config', 'user.signingkey', sk.pubPath], { cwd: repo });
  console.log('  PASS: software .pub rejected; hardware tier refused');

  // ---------- 4. /api/git/ssh-keys ----------
  console.log('[4/5] Checking GET /api/git/ssh-keys on a live server…');
  const port = 4896;
  const srv = spawn(process.execPath, [path.join(REPO, 'server', 'index.js'), '--no-open', '--port', String(port), '--manuscripts', path.join(work, 'Manuscripts'), '--wiki', 'http://127.0.0.1:49999'], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Server start timeout')), 8000);
      srv.stdout.on('data', (d) => { if (String(d).includes('ZOADRA DOCUWRITER')) { clearTimeout(t); resolve(); } });
      srv.stderr.on('data', (d) => process.stderr.write(d));
      srv.on('exit', (code) => { clearTimeout(t); reject(new Error(`Server exited early with ${code}`)); });
    });
    const r = await (await fetch(`http://127.0.0.1:${port}/api/git/ssh-keys`)).json();
    assert.equal(r.secretive.agentRunning, true);
    assert.equal(r.secretive.keyCount, 1);
    assert.ok(Array.isArray(r.keys) && r.keys.some((k) => k.pubPath === sk.pubPath && k.hardwareBacked));
    assert.ok('defaultKey' in r && 'defaultEnabled' in r);
    console.log(`  PASS: inventory reports ${r.secretive.keyCount} Secure Enclave key, agent running`);
  } finally {
    srv.kill('SIGTERM');
  }

  // ---------- 5. refusal and offline errors ----------
  console.log('[5/5] Checking errors for a refused signature and a closed Secretive…');
  stopAgent();
  startAgent();
  // Load a confirm-required key (refuses like a cancelled Touch ID prompt) and point the repo at it.
  const confirmKey = path.join(work, 'confirm_p384');
  execFileSync('ssh-keygen', ['-q', '-t', 'ecdsa', '-b', '384', '-N', '', '-C', 'confirm@example.invalid', '-f', confirmKey]);
  execFileSync('ssh-add', ['-q', '-c', confirmKey], { env: agentEnv(), stdio: 'ignore' });
  fs.rmSync(confirmKey);
  const ck = (await getSshKeyInventory()).keys.find((k) => k.source === 'secretive');
  await setRepoSigning(repo, { enabled: true, keyPath: ck.pubPath, email: EMAIL });
  fs.appendFileSync(path.join(repo, 'chapter.md'), 'A second line.\n');
  const refused = await expectReject(commitChanges(repo, { message: 'Refused', stageAll: true }), 'SECRETIVE_REFUSED', 'refused signature');
  assert.match(refused.message, /Touch ID prompt was cancelled/);

  stopAgent();
  const off = await getSshKeyInventory();
  assert.equal(off.secretive.agentRunning, false);
  const offKey = off.keys.find((k) => k.pubPath === ck.pubPath);
  assert.ok(offKey && offKey.hasPrivate === false && offKey.live === false, 'mirrored key shown but disabled while Secretive is closed');
  await expectReject(verifyLiveHardwareKey(ck.pubPath), 'SECRETIVE_OFFLINE', 'verifyLiveHardwareKey offline');
  const offStatus = await getRepoSigningStatus(repo);
  assert.equal(offStatus.hardwareBacked, false);
  assert.match(offStatus.hardwareError, /Secretive is not running/);
  await expectReject(commitChanges(repo, { message: 'Offline', stageAll: true }), 'SECRETIVE_OFFLINE', 'commit while closed');
  console.log('  PASS: clear errors for a cancelled Touch ID prompt and a closed Secretive');

  console.log('\nSECRETIVE VERIFICATION PASSED');
} finally {
  stopAgent();
  fs.rmSync(work, { recursive: true, force: true });
}
