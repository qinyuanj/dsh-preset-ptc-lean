import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Hashes pinned from dsh-ops@0.5.11. All files except batching-guidance.js are verbatim.
// Upstream lib/ptc/batching-guidance.js SHA-256: 41d37b1ef789c3f9ebd36ed4655c28011ea252b85bcc1fb5eab7836b32edfdd0.
// Vendored batching-guidance.js replaces only the single ../policy.js import with a local ops_ prefix helper (see vendor/dsh-ops/NOTICE.md).
const snapshots = {
  'vendor/dsh-ops/batching-guidance.js': 'b5a2d645b6d7afa1cddc2ad58478c29bd8a176511289f1117f95416834fb44fc',
  'vendor/dsh-ops/shell-file-work.js': 'fd568079bc37db4b844cb932708b5383e2fcc7fc74f319628ef710a68fe61adf',
  'vendor/dsh-ops/LICENSE': '5b6633db7dfb5f2eee5c8ea51e8a9e44b242a1051c3e2f2fd04c6992f754cbd4',
  'prompts/batching-guidance.md': '6b0a6687854a5492568254f4e4f9722484e6c59eb8b57f16c53f41efc7e8d291',
  'test/fixtures/ops-ptc-0.5.11.patch.yml': 'e1e42a37c0cfa9478b4237a68bcd3b0d1c1962536bc1af8959bc5e6f358c5d66',
};
for (const [file, expected] of Object.entries(snapshots)) {
  test(`OPS 0.5.11 snapshot matches pinned bytes: ${file}`, () => {
    const data = readFileSync(new URL(`../${file}`, import.meta.url));
    assert.equal(createHash('sha256').update(data).digest('hex'), expected);
  });
}
