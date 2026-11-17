import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Hashes recorded from the published dsh-ops@0.5.5 inputs before copying.
const snapshots = {
  'vendor/dsh-ops/batching-guidance.js': 'd89fcc09bde6e3712fe973fc78f6f7d698ff7dcd6d1883de2591cf2367c0140b',
  'vendor/dsh-ops/shell-file-work.js': 'fd568079bc37db4b844cb932708b5383e2fcc7fc74f319628ef710a68fe61adf',
  'vendor/dsh-ops/LICENSE': '5b6633db7dfb5f2eee5c8ea51e8a9e44b242a1051c3e2f2fd04c6992f754cbd4',
  'prompts/batching-guidance.md': 'c1cb869e193ff958668e54820f8c0ddd9e4b9ab6b28c330a3de238cdf7a4d8f9',
  'test/fixtures/ops-ptc-0.5.5.patch.yml': '1691e71dd107ec5844aa17ce6f2abe7275efcfccf3ac0d0e84c842ea20896df4',
};
for (const [file, expected] of Object.entries(snapshots)) {
  test(`OPS 0.5.5 snapshot retains upstream bytes: ${file}`, () => {
    const data = readFileSync(new URL(`../${file}`, import.meta.url));
    assert.equal(createHash('sha256').update(data).digest('hex'), expected);
  });
}
