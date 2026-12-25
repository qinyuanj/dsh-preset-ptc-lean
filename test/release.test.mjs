import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { integrityOf, packEntry, planPublish, publishVerified } from '../scripts/release.mjs';

test('packEntry reads npm 11 arrays and npm 12 keyed objects', () => {
  const entry = { filename: 'pkg.tgz', files: [{ path: 'package.json' }] };
  assert.equal(packEntry([entry], 'dsh-preset-ptc-lean'), entry);
  assert.equal(packEntry({ 'dsh-preset-ptc-lean': entry }, 'dsh-preset-ptc-lean'), entry);
  assert.equal(packEntry(undefined, 'dsh-preset-ptc-lean'), undefined);
});

const INTEGRITY = integrityOf(Buffer.from('release-bytes'));

test('planPublish publishes only when the version is absent (E404)', () => {
  assert.deepEqual(planPublish({ ok: false, notFound: true }, INTEGRITY), { action: 'publish' });
  assert.throws(() => planPublish({ ok: false, notFound: false, error: 'network down' }, INTEGRITY), /network down/);
});

test('planPublish skips identical integrity and refuses different integrity', () => {
  assert.equal(planPublish({ ok: true, data: { 'dist.integrity': INTEGRITY } }, INTEGRITY).action, 'skip');
  assert.equal(planPublish({ ok: true, data: { 'dist.integrity': 'sha512-other' } }, INTEGRITY).action, 'conflict');
});

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptc-lean-publish-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const tgz = path.join(dir, 'dsh-preset-ptc-lean-1.3.0.tgz');
  fs.writeFileSync(tgz, 'release-bytes');
  fs.writeFileSync(path.join(dir, 'release-artifact.json'), JSON.stringify({
    name: 'dsh-preset-ptc-lean',
    version: '1.3.0',
    integrity: INTEGRITY,
  }));
  return { tgz };
}

test('publishVerified uploads once and verifies registry metadata and integrity', async (t) => {
  const { tgz } = fixture(t);
  let state = 'absent';
  let publishes = 0;
  const result = await publishVerified(tgz, {
    viewFn: () => state === 'absent'
      ? { ok: false, notFound: true }
      : { ok: true, data: { version: '1.3.0', 'dist.integrity': INTEGRITY, 'dist.attestations': { provenance: {} } } },
    npmFn: (args) => { publishes += 1; assert.equal(args[0], 'publish'); state = 'published'; return { status: 0, stdout: 'ok' };
    },
    sleepFn: async () => {},
    log: () => {},
    logError: () => {},
  });
  assert.equal(publishes, 1);
  assert.equal(result.remote.version, '1.3.0');
});

test('publishVerified reconciles a failed publish command that actually landed', async (t) => {
  const { tgz } = fixture(t);
  let landed = false;
  let publishes = 0;
  const result = await publishVerified(tgz, {
    viewFn: () => landed
      ? { ok: true, data: { version: '1.3.0', 'dist.integrity': INTEGRITY } }
      : { ok: false, notFound: true },
    npmFn: () => { publishes += 1; landed = true; return { status: 1, stderr: 'network timeout' };
    },
    sleepFn: async () => {},
    log: () => {},
    logError: () => {},
  });
  assert.equal(publishes, 1);
  assert.equal(result.remote['dist.integrity'], INTEGRITY);
});

test('publishVerified refuses a tarball or registry version with different bytes', async (t) => {
  const { tgz } = fixture(t);
  await assert.rejects(publishVerified(tgz, {
    viewFn: () => ({ ok: true, data: { version: '1.3.0', 'dist.integrity': 'sha512-other' } }),
    npmFn: () => { throw new Error('must not publish'); },
  }), /different integrity/);

  fs.writeFileSync(tgz, 'tampered');
  await assert.rejects(publishVerified(tgz, {}), /does not match verified release-artifact/);
});

test('publishVerified waits across delayed registry visibility and forwards publish notices', async (t) => {
  const { tgz } = fixture(t);
  let polls = 0;
  let sleeps = 0;
  const stderr = [];
  const result = await publishVerified(tgz, {
    viewFn: () => {
      polls += 1;
      if (polls <= 3) return { ok: false, notFound: true };
      return { ok: true, data: { version: '1.3.0', 'dist.integrity': INTEGRITY } };
    },
    npmFn: () => ({ status: 0, stdout: '+ dsh-preset-ptc-lean@1.3.0\n', stderr: 'npm notice provenance\n' }),
    sleepFn: async () => { sleeps += 1; },
    maxAttempts: 5,
    pollIntervalMs: 1,
    log: () => {},
    logError: (text) => stderr.push(text),
  });
  assert.equal(sleeps, 2);
  assert.deepEqual(stderr, ['npm notice provenance\n']);
  assert.equal(result.remote.version, '1.3.0');
});
