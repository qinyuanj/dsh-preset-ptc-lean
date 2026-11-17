#!/usr/bin/env node
// Usage: node check.mjs [--ptc /path/to/ptc.patch.yml]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const root = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
// Treat loader expressions as strings; do not evaluate them during validation.
const parsePatch = (file) => YAML.parse(fs.readFileSync(file, 'utf8').replace(/!!js\s+/g, ''));
const document = parsePatch(path.join(root, 'cordis.patch.yml'));
const omissions = new Set(['command-goal', 'tool-goal', 'planning', 'tool-ask-user', 'tool-schedule']);
const filterId = 'ptc-lean-hide-host-ask-tool';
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
const declaration = presetOf(document);
assert.equal(manifest.name, 'dsh-preset-ptc-lean');
assert.equal(manifest.dsh?.bundle?.patch, './cordis.patch.yml');
assert.equal(declaration.id, 'preset-ptc-lean');
assert.equal(declaration.config.id, 'ptc-lean');
assert.equal(declaration.config.name, 'PTC 精简模式');
const plugins = declaration.config.plugins;
const rows = flatten(plugins);
assert.equal(new Set(rows.map((row) => row.id)).size, rows.length, 'duplicate row ids');
for (const id of omissions) assert.ok(!rows.some((row) => row.id === id), `${id} must be omitted`);
for (const id of ['tool-executor-ptc', 'tool-office', 'tool-subagent', 'tool-subagent-fork', 'tool-todo', 'tool-web']) {
  assert.ok(rows.some((row) => row.id.split('/').at(-1) === id), `${id} must be retained`);
}
for (const id of ['delegation/workflow-ptc', 'delegation/tool-workflow', 'tool-plugin-manager', 'tool-plugin-market']) {
  assert.equal(rows.find((row) => row.id === id)?.disabled, true, `${id} follows PTC defaults`);
}
assert.equal(rows.find((row) => row.id === 'tool-bash')?.disabled, "process.platform === 'win32'");
assert.equal(rows.find((row) => row.id === 'tool-pwsh')?.disabled, "process.platform !== 'win32'");
assert.equal(plugins.filter((row) => row.id === filterId).length, 1);
assert.equal(plugins.find((row) => row.id === filterId)?.name, `${manifest.name}/hide-host-ask-tool.js`);
for (const platform of ['win32', 'linux']) {
  const enabled = ['tool-bash', 'tool-pwsh'].filter((id) => {
    const expression = plugins.find((row) => row.id === id).disabled;
    return !Function('process', `return (${expression})`)({ platform });
  });
  assert.deepEqual(enabled, [platform === 'win32' ? 'tool-pwsh' : 'tool-bash']);
}
const ptcIndex = process.argv.indexOf('--ptc');
if (ptcIndex !== -1) {
  const source = process.argv[ptcIndex + 1];
  assert.ok(source, '--ptc requires a path');
  const official = presetOf(parsePatch(source)).config.plugins;
  const expected = official.filter((row) => !omissions.has(row.id));
  assert.deepEqual(plugins.filter((row) => row.id !== filterId), expected,
    'PTC Lean must equal shipped PTC minus the documented omissions, plus the scoped host-tool filter');
  console.log(`OK PTC parity: ${flatten(expected).length} retained rows, ${flatten(official).length - flatten(expected).length} omitted rows`);
}
console.log(`OK ${manifest.name}@${manifest.version}: manifest, omissions, PTC executor, platform switches, scoped filter`);
