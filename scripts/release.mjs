#!/usr/bin/env node
// Release verification and idempotent OIDC publish helper.
// Usage:
//   node scripts/release.mjs verify <output-dir>
//   node scripts/release.mjs publish <tarball-path>
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REGISTRY = 'https://registry.npmjs.org/';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const REQUIRED_FILES = [
  'README.md',
  'cordis.patch.yml',
  'hide-harness-identity.js',
  'hide-host-ask-tool.js',
  'icon.svg',
  'locale/en.json',
  'locale/zh.json',
  'ops-batching.js',
  'package.json',
  'prompts/batching-guidance.md',
  'vendor/dsh-ops/LICENSE',
  'vendor/dsh-ops/NOTICE.md',
  'vendor/dsh-ops/batching-guidance.js',
  'vendor/dsh-ops/shell-file-work.js',
];
const FORBIDDEN_PATH = /(^|\/)\.npmrc$|\.(?:log|tgz)$|^(?:test|scripts|docs|\.github|node_modules)(?:\/|$)/;
const PRIVATE_OPS_IMPORT = /dsh-ops\/lib\//;

function npmCliPath() {
  const explicit = [process.env.RELEASE_NPM_CLI, process.env.npm_execpath].filter(Boolean);
  const bundledDir = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin');
  const prefixJs = path.join(bundledDir, 'npm-prefix.js');
  const globalPrefix = fs.existsSync(prefixJs)
    ? spawnSync(process.execPath, [prefixJs], { encoding: 'utf8' }).stdout?.trim()
    : '';
  const candidates = [
    ...explicit,
    globalPrefix && path.join(globalPrefix, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(bundledDir, 'npm-cli.js'),
    path.resolve(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error('Cannot locate npm-cli.js; set RELEASE_NPM_CLI.');
  return found;
}

function runNode(args, options = {}) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) throw new Error('Command failed (' + result.status + '): node ' + args.join(' '));
}

function runNpm(args) {
  return spawnSync(process.execPath, [npmCliPath(), ...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

export function packEntry(parsed, name) {
  if (Array.isArray(parsed)) return parsed[0];
  return parsed?.[name] ?? Object.values(parsed ?? {})[0];
}

export function integrityOf(bytes) {
  return 'sha512-' + crypto.createHash('sha512').update(bytes).digest('base64');
}

// Decide from current registry state so retries converge on the same end state.
export function planPublish(view, expectedIntegrity) {
  if (view.ok) {
    const remoteIntegrity = view.data?.['dist.integrity'];
    if (remoteIntegrity === expectedIntegrity) return { action: 'skip', reason: 'version already published with identical integrity' };
    return { action: 'conflict', reason: 'version already exists with different integrity (' + remoteIntegrity + ')' };
  }
  if (view.notFound) return { action: 'publish' };
  throw new Error('Cannot determine registry state before publishing: ' + view.error);
}

function viewVersion(name, version) {
  const result = runNpm(['view', name + '@' + version, 'version', 'dist.integrity', 'dist.tarball', 'dist.attestations', '--json', '--prefer-online', '--registry', REGISTRY]);
  if (result.status === 0) {
    const parsed = JSON.parse(result.stdout);
    return { ok: true, data: Array.isArray(parsed) ? parsed[0] : parsed };
  }
  const output = (result.stderr || '') + '\n' + (result.stdout || '');
  return { ok: false, notFound: /\bE404\b/.test(output), error: output.trim() };
}

async function checkIsolatedInstall(tgzPath, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptc-lean-release-'));
  try {
    const install = runNpm(['install', '--prefix', dir, '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', tgzPath]);
    if (install.status !== 0) throw new Error('Isolated install failed:\n' + install.stderr + '\n' + install.stdout);
    const pkgDir = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(dir, 'node_modules', 'dsh-ops'))) {
      throw new Error('Isolated install pulled in optional dsh-ops unexpectedly');
    }
    for (const entry of ['package.json', 'cordis.patch.yml', 'hide-host-ask-tool.js', 'hide-harness-identity.js', 'ops-batching.js']) {
      assert.ok(fs.existsSync(path.join(pkgDir, entry)), 'Missing installed entry ' + entry);
    }
    for (const entry of ['./hide-host-ask-tool.js', './hide-harness-identity.js', './ops-batching.js']) {
      const mod = await import(pathToFileURL(path.join(pkgDir, entry)).href);
      assert.ok(mod && typeof mod === 'object', 'Cannot import ' + entry);
    }
    console.log('Isolated install without dsh-ops and public entry imports OK');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function verifyAndPack(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const clean = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' });
  if (clean.status !== 0 || clean.stdout.trim() !== '') throw new Error('Git working tree must be clean before verifying a release');
  if (process.env.GITHUB_REPOSITORY && process.env.GITHUB_SHA) {
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
    assert.equal(head, process.env.GITHUB_SHA, 'Checked out commit does not match GITHUB_SHA');
  }
  runNode(['--test'], { cwd: root });
  runNode(['check.mjs'], { cwd: root });

  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(manifest.repository?.url?.includes('qinyuanj/dsh-preset-ptc-lean'), 'repository.url must point to qinyuanj/dsh-preset-ptc-lean');

  const pack = runNpm(['pack', '--json', '--pack-destination', outDir]);
  if (pack.status !== 0) throw new Error('npm pack failed:\n' + pack.stderr);
  const packed = packEntry(JSON.parse(pack.stdout), manifest.name);
  assert.ok(Array.isArray(packed?.files) && packed.filename, 'Unexpected npm pack --json structure');
  const paths = packed.files.map((file) => file.path).sort();
  assert.deepEqual(paths, [...REQUIRED_FILES].sort(), 'Archive file list differs from the expected release contents');
  for (const filePath of paths) {
    assert.ok(!FORBIDDEN_PATH.test(filePath), 'Archive must not contain ' + filePath);
    if (filePath.endsWith('.js')) {
      assert.ok(!PRIVATE_OPS_IMPORT.test(fs.readFileSync(path.join(root, filePath), 'utf8')), 'Private OPS import in ' + filePath);
    }
  }
  const tgzPath = path.join(outDir, packed.filename);
  const bytes = fs.readFileSync(tgzPath);
  const integrity = integrityOf(bytes);
  const sha1 = crypto.createHash('sha1').update(bytes).digest('hex');
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  assert.equal(packed.integrity, integrity, 'npm pack integrity mismatch with tarball bytes');
  assert.equal(packed.shasum, sha1, 'npm pack shasum mismatch with tarball bytes');
  await checkIsolatedInstall(tgzPath, manifest.name);

  const artifact = {
    name: manifest.name,
    version: manifest.version,
    commit: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim(),
    files: paths,
    filename: path.basename(tgzPath),
    integrity,
    sha1,
    sha256,
    size: bytes.length,
  };
  fs.writeFileSync(path.join(outDir, 'release-artifact.json'), JSON.stringify(artifact, null, 2) + '\n');
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `tgz=${tgzPath}\nversion=${manifest.version}\nintegrity=${integrity}\n`);
  }
  console.log('Verified ' + artifact.name + '@' + artifact.version + ' (' + paths.length + ' files) integrity ' + integrity);
  return artifact;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function publishVerified(tgzPath, {
  viewFn = viewVersion,
  npmFn = runNpm,
  sleepFn = sleep,
  maxAttempts = 36,
  pollIntervalMs = 10000,
  log = console.log,
  logError = (text) => process.stderr.write(text),
} = {}) {
  const absTgz = path.resolve(tgzPath);
  const metaPath = path.join(path.dirname(absTgz), 'release-artifact.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const integrity = integrityOf(fs.readFileSync(absTgz));
  assert.equal(integrity, meta.integrity, 'Tarball does not match verified release-artifact.json');

  const before = planPublish(viewFn(meta.name, meta.version), integrity);
  if (before.action === 'conflict') throw new Error(before.reason);
  if (before.action === 'publish') {
    log('Publishing ' + absTgz + ' via npm OIDC trusted publishing...');
    const result = npmFn(['publish', absTgz, '--access', 'public', '--registry', REGISTRY]);
    if (result.status !== 0) {
      logError((result.stdout || '') + '\n' + (result.stderr || ''));
      const afterError = viewFn(meta.name, meta.version);
      const retryPlan = planPublish(afterError, integrity);
      if (retryPlan.action !== 'skip') throw new Error('npm publish failed (exit ' + result.status + '): ' + (afterError.error || 'version still absent on registry'));
      log('Publish command reported an error, but registry already holds identical integrity.');
    } else {
      if (result.stderr) logError(result.stderr);
      if (result.stdout) log(result.stdout.trim());
    }
  } else {
    log(before.reason);
  }

  let remote;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const view = viewFn(meta.name, meta.version);
    if (view.ok) {
      assert.equal(view.data.version, meta.version, 'Registry reported unexpected version');
      assert.equal(view.data['dist.integrity'], integrity, 'Registry integrity differs from verified tarball');
      remote = view.data;
      break;
    }
    if (attempt + 1 < maxAttempts) {
      if (attempt === 0 || (attempt + 1) % 6 === 0) {
        log('Waiting for ' + meta.name + '@' + meta.version + ' to become visible on registry (attempt ' + (attempt + 1) + '/' + maxAttempts + ')...');
      }
      await sleepFn(pollIntervalMs);
    }
  }
  if (!remote) throw new Error('Published version did not become visible on the registry');
  log('Registry verified ' + meta.name + '@' + meta.version + ' integrity ' + integrity);
  log('Attestations: ' + JSON.stringify(remote['dist.attestations'] ?? null));
  return { ...meta, remote };
}

async function main() {
  const [command, target] = process.argv.slice(2);
  if (command === 'verify' && target) {
    await verifyAndPack(path.resolve(target));
  } else if (command === 'publish' && target) {
    await publishVerified(target);
  } else {
    console.error('Usage: node scripts/release.mjs verify <output-dir> | publish <tarball-path>');
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
