#!/usr/bin/env node
// Usage: node check.mjs [--ops /path/to/ops-ptc.patch.yml | --ptc /path/to/ptc.patch.yml]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const root = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
// Preserve loader expressions as strings without executing them.
const parsePatch = (file) => YAML.parse(fs.readFileSync(file, 'utf8').replace(/!!js\s+/g, ''));
const omissions = new Set(['command-goal', 'tool-goal', 'planning', 'tool-ask-user', 'tool-schedule', 'tool-web']);
const additions = [
  { id: 'ptc-lean-hide-host-ask-tool', name: 'dsh-preset-ptc-lean/hide-host-ask-tool.js' },
  { id: 'ptc-lean-batching-guidance', name: 'dsh-preset-ptc-lean/ops-batching.js' },
  { id: 'ptc-lean-hide-harness-identity', name: 'dsh-preset-ptc-lean/hide-harness-identity.js' },
];
function presetOf(doc) {
  const row = doc?.[0]?.insert?.find((entry) => entry.name === '@deepseek-ai/dsh-agent-preset');
  assert.ok(Array.isArray(row?.config?.plugins), 'missing preset declaration');
  return row;
}
function flatten(rows, prefix = '') {
  return rows.flatMap((row) => [
    { ...row, id: prefix + row.id },
    ...(row.group === true ? flatten(row.config, `${prefix}${row.id}/`) : []),
  ]);
}
const declaration = presetOf(parsePatch(path.join(root, 'cordis.patch.yml')));
assert.equal(manifest.name, 'dsh-preset-ptc-lean');
assert.equal(manifest.dsh?.bundle?.patch, './cordis.patch.yml');
assert.equal(declaration.id, 'preset-ptc-lean');
assert.equal(declaration.config.id, 'ptc-lean');
assert.equal(declaration.config.name, 'PTC 精简模式');
assert.equal(declaration.config.order, 7);
const plugins = declaration.config.plugins;
const rows = flatten(plugins);
assert.equal(new Set(rows.map((row) => row.id)).size, rows.length, 'duplicate row ids');
function checkParity(source, label) {
  const baseline = presetOf(parsePatch(source));
  assert.ok(baseline.config.id === 'ops-ptc' || baseline.config.id === 'ptc', `${label}: requires the OPS PTC or official PTC preset`);
  for (const id of omissions) {
    assert.ok(baseline.config.plugins.some((row) => row.id === id), `${label}: missing omission ${id}`);
  }
  const retained = baseline.config.plugins.filter((row) => !omissions.has(row.id));
  assert.deepEqual(plugins, [...retained, ...additions],
    `${label}: retain baseline PTC rows exactly, omit six, then append the three scoped plugins`);
  console.log(`OK ${label}: ${flatten(retained).length} retained rows, six top-level omissions, three scoped additions`);
}
checkParity(path.join(root, 'test/fixtures/ops-ptc-0.5.11.patch.yml'), 'OPS 0.5.11 fixture parity');
const args = process.argv.slice(2);
assert.ok(args.length === 0 || (args.length === 2 && (args[0] === '--ops' || args[0] === '--ptc')),
  'Usage: node check.mjs [--ops /path/to/ops-ptc.patch.yml | --ptc /path/to/ptc.patch.yml]');
if (args.length) checkParity(path.resolve(args[1]), args[0] === '--ptc' ? 'official PTC parity' : 'installed OPS parity');
console.log(`OK ${manifest.name}@${manifest.version}: identity, order, complete row parity and scoped plugins`);
