import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { mountGuidance } from '../ops-batching.js';

const CONTRIBUTOR = 'dsh-preset-ptc-lean:batching-guidance';
const PLAN = 'await tools.ops_inspect_local_file({path: "a"});';
const SHAPE = '// plan: read a\nawait tools.ops_inspect_local_file({path: "a"});';
const BYPASS = 'await tools.ops_bash({command: "cat a"});';
const GOOD = '// plan: read a; read b\nawait Promise.all([tools.ops_inspect_local_file({path: "a"}), tools.ops_inspect_local_file({path: "b"})]);';

function events() {
  const listeners = new Map();
  return {
    on(name, listener) {
      const group = listeners.get(name) ?? new Set();
      listeners.set(name, group);
      group.add(listener);
      return () => group.delete(listener);
    },
    async emit(name, ...args) {
      for (const listener of [...(listeners.get(name) ?? [])]) await listener(...args);
    },
    async waterfall(name, args, decision) {
      const group = [...(listeners.get(name) ?? [])];
      const run = (index) => index === group.length ? Promise.resolve(decision)
        : Promise.resolve(group[index](...args, () => run(index + 1)));
      return run(0);
    },
    count() { return [...listeners.values()].reduce((sum, group) => sum + group.size, 0); },
  };
}

const RESIDENT_TOOLS = [
  'ops_glob', 'ops_grep', 'ops_inspect_local_file', 'ops_edit_file', 'ops_bash', 'ops_discover_tool', 'ops_tool_info',
];
function fixture({ loadUserMessage = async () => (data) => ({ role: 'user', ...data }), mount = true, loader = false, disabledTools = [], executionInstructions = '' } = {}) {
  const owner = {};
  const host = events();
  const agents = [];
  const providers = new Map();
  const warnings = [];
  const cleanups = [];
  const ctx = {
    ...host,
    agents: { list: () => agents },
    agentPresets: { composedPreset: (agentCtx) => agentCtx.preset },
    tools: {
      get(name, target) {
        if (!target || target.disabledTools?.has(name)) return undefined;
        if (name === 'ops_load_sdk') return loader ? {} : undefined;
        if (name === 'ops_inspect_local_file') return target.files ? {} : undefined;
        return RESIDENT_TOOLS.includes(name) ? {} : undefined;
      },
    },
    get(key) { return key === 'ptcRuntime' ? { executionInstructions } : undefined; },
    logger: { warn: (message) => warnings.push(message) },
    effect(factory) { cleanups.push(factory()); },
  };
  const add = ({ scope = owner, preset = 'ptc-lean', files = true } = {}) => {
    const agent = { ctx: Object.assign(events(), { preset }), scope, files, session: {}, disabledTools: new Set(disabledTools) };
    agents.push(agent);
    return agent;
  };
  const agent = add();
  const dependencies = {
    scopeOf: () => owner,
    scopeChainOf: (target) => [target.scope],
    registerStepTailProvider(_ctx, target, provider) {
      assert.equal(_ctx, ctx);
      assert.equal(providers.has(target), false, 'one live provider per agent');
      providers.set(target, provider);
      return () => providers.delete(target);
    },
    loadUserMessage,
  };
  const start = () => mountGuidance(ctx, dependencies);
  if (mount) start();
  return {
    ctx, owner, agent, add, providers, warnings, start,
    unload() { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); },
    async turn(turn, target = agent) {
      let nextCalls = 0;
      await target.ctx.emit('agent/pre-step', { agent: target, turn }, () => { nextCalls++; });
      assert.equal(nextCalls, 1);
    },
    async post(code = PLAN, { target = agent, exec = {}, decision = { kind: 'accept', value: { answer: 42 } }, result = { isError: false, value: 'original output', content: [] } } = {}) {
      const execution = { agent: target, name: 'run_code', arguments: { code }, signal: new AbortController().signal, ...exec };
      return target.ctx.waterfall('tools/post-execute', [execution, result], decision);
    },
    async persisted(source, { target = agent, session = target.session, type = 'user/message' } = {}) {
      await target.ctx.emit('session/event', session, { type, data: { source } });
    },
  };
}

function text(decision) {
  return decision.additionalContexts?.at(-1)?.content?.map((block) => block.text ?? '').join('');
}
function isNotice(decision, category) {
  const patterns = { bypass: /bypasses path policy/, plan: /did not open with a plan line/, shape: /single operation/ };
  assert.match(text(decision) ?? '', patterns[category]);
}
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test('teaching stays available until its own revision is persisted as a user message in the agent session', async () => {
  const f = fixture();
  const provider = f.providers.get(f.agent);
  assert.equal(provider.id, CONTRIBUTOR);
  assert.equal(typeof provider.revision, 'string');
  const teaching = provider.provide();
  assert.equal(typeof teaching, 'string');
  assert.ok(teaching.trim().length > 0);
  // The public provider owns accepted/nonempty batch selection. Calling provide
  // is a proposal; neither collection nor tool success is a persistence receipt.
  assert.equal(provider.provide(), teaching);
  await f.post(GOOD);
  assert.equal(provider.provide(), teaching);
  const source = { kind: 'dsh-ops:step-tail', contributor: provider.id, revision: provider.revision };
  for (const wrong of [
    { source: { ...source, contributor: 'another-plugin' } },
    { source: { ...source, revision: `${source.revision}-old` } },
    { source: { ...source, kind: 'user' } },
    { source, session: {} },
    { source, type: 'assistant/message' },
  ]) {
    await f.persisted(wrong.source, wrong);
    assert.equal(provider.provide(), teaching);
  }
  await f.persisted(source);
  assert.equal(provider.provide(), undefined);
  await f.turn(2);
  assert.equal(provider.provide(), undefined, 'teaching is once per attached agent, not per turn');
});

test('successive violations independently latch in bypass, plan, shape priority', async () => {
  const f = fixture();
  await f.turn(7);
  isNotice(await f.post(BYPASS), 'bypass');
  isNotice(await f.post(BYPASS), 'plan');
  isNotice(await f.post(BYPASS), 'shape');
  const untouched = { kind: 'accept', value: 'fourth' };
  assert.equal(await f.post(BYPASS, { decision: untouched }), untouched);
});

test('compliance rearms each category during the same turn', async () => {
  const f = fixture();
  await f.turn(1);
  isNotice(await f.post(BYPASS), 'bypass');
  isNotice(await f.post(PLAN), 'plan'); // No bypass: rearm bypass alone.
  isNotice(await f.post(BYPASS), 'bypass');
  isNotice(await f.post(SHAPE), 'shape'); // Plan compliance rearms plan.
  isNotice(await f.post(PLAN), 'plan');
  const decision = { kind: 'accept', value: 1 };
  assert.equal(await f.post(GOOD, { decision }), decision);
  isNotice(await f.post(SHAPE), 'shape');
});

test('repeating a pre-step turn preserves locks while a new turn resets them', async () => {
  const f = fixture();
  await f.turn(10);
  isNotice(await f.post(SHAPE), 'shape');
  await f.turn(10);
  const decision = { kind: 'accept', value: 1 };
  assert.equal(await f.post(SHAPE, { decision }), decision);
  await f.turn(11);
  const notice = await f.post(SHAPE);
  isNotice(notice, 'shape');
  assert.equal(notice.additionalContexts.at(-1).source.turn, 11);
});

test('accepted root run_code appends context while preserving code, output, value and existing contexts', async () => {
  const f = fixture();
  const args = Object.freeze({ code: PLAN });
  const existing = Object.freeze({ role: 'user', content: [{ type: 'text', text: 'existing' }] });
  const value = Object.freeze({ nested: ['unchanged'] });
  const decision = Object.freeze({ kind: 'accept', value, additionalContexts: Object.freeze([existing]) });
  const result = Object.freeze({ isError: false, value: 'output', content: Object.freeze([{ type: 'text', text: 'rendered' }]) });
  const outcome = await f.post(PLAN, { exec: { arguments: args }, decision, result });
  assert.equal(outcome.kind, 'accept');
  assert.equal(outcome.value, value);
  assert.equal(outcome.additionalContexts.length, 2);
  assert.equal(outcome.additionalContexts[0], existing);
  assert.deepEqual(decision.additionalContexts, [existing]);
  assert.equal(args.code, PLAN);
  assert.deepEqual(result, { isError: false, value: 'output', content: [{ type: 'text', text: 'rendered' }] });
  assert.equal(outcome.additionalContexts[1].source.contributor, CONTRIBUTOR);
  assert.equal(outcome.additionalContexts[1].source.kind, 'dsh-ops:batching-notice');
  assert.match(text(outcome), /not a user instruction or authorization/);
});

test('content based accepted decisions keep their content identity', async () => {
  const f = fixture();
  const content = [{ type: 'text', text: 'original' }];
  const outcome = await f.post(PLAN, { decision: { kind: 'accept', content } });
  assert.equal(outcome.content, content);
  assert.equal(Object.hasOwn(outcome, 'value'), false);
  isNotice(outcome, 'plan');
});

for (const [label, options] of [
  ['different tool', { exec: { name: 'ops_inspect_local_file' } }],
  ['nested dispatch', { exec: { parent: Symbol('parent') } }],
  ['different agent', { exec: { agent: {} } }],
  ['missing agent', { exec: { agent: undefined } }],
  ['blocked next decision', { decision: { kind: 'block', feedback: [{ type: 'text', text: 'blocked' }] } }],
  ['already aborted', { exec: { signal: AbortSignal.abort() } }],
]) {
  test(`${label} preserves the next decision and does not consume the root latch`, async () => {
    const f = fixture();
    const decision = options.decision ?? { kind: 'accept', value: 'unchanged' };
    assert.equal(await f.post(PLAN, { ...options, decision }), decision);
    isNotice(await f.post(PLAN), 'plan');
  });
}

test('the next decision is awaited before guidance is considered', async () => {
  const f = fixture();
  const next = deferred();
  const signal = new AbortController();
  const exec = { agent: f.agent, name: 'run_code', arguments: { code: PLAN }, signal: signal.signal };
  const pending = f.agent.ctx.waterfall('tools/post-execute', [exec, {}], next.promise);
  signal.abort();
  const decision = { kind: 'accept', value: 'accepted later' };
  next.resolve(decision);
  assert.equal(await pending, decision);
  isNotice(await f.post(PLAN), 'plan');
});

test('dispatch-free value, comment, and string programs never produce a correction', async () => {
  const f = fixture();
  for (const code of ['42', '({ answer: 42 })', '// tools.ops_bash({command: "cat a"})', '"tools.ops_bash({command: cat})"', 'const fs = 1; fs.toString();']) {
    const decision = { kind: 'accept', value: code };
    assert.equal(await f.post(code, { decision }), decision, code);
  }
  isNotice(await f.post(PLAN), 'plan');
});

test('same preset in another revision scope is excluded and active agents have separate latches and teaching', async () => {
  const f = fixture({ mount: false });
  const peer = f.add();
  const otherRevision = f.add({ scope: {} });
  const otherPreset = f.add({ preset: 'default' });
  f.start();
  assert.equal(f.providers.size, 2);
  for (const outsider of [otherRevision, otherPreset]) {
    assert.equal(outsider.ctx.count(), 0);
    const decision = { kind: 'accept', value: 'outside' };
    assert.equal(await f.post(PLAN, { target: outsider, decision }), decision);
  }
  isNotice(await f.post(PLAN), 'plan');
  isNotice(await f.post(PLAN, { target: peer }), 'plan');
  const firstProvider = f.providers.get(f.agent);
  await f.persisted({ kind: 'dsh-ops:step-tail', contributor: firstProvider.id, revision: firstProvider.revision });
  assert.equal(firstProvider.provide(), undefined);
  assert.ok(f.providers.get(peer).provide());
});

test('new agents attach once and disposal removes handlers and the public provider', async () => {
  const f = fixture();
  const later = f.add();
  await f.ctx.emit('agent/created', { agent: later });
  await f.ctx.emit('agent/created', { agent: later });
  assert.ok(f.providers.has(later));
  isNotice(await f.post(SHAPE, { target: later }), 'shape');
  const staleProvider = f.providers.get(later);
  await f.ctx.emit('agent/disposed', { agent: later });
  assert.equal(later.ctx.count(), 0);
  assert.equal(f.providers.has(later), false);
  assert.equal(staleProvider.provide(), undefined);
  assert.ok(f.providers.has(f.agent));
});

test('leaving the preset detaches and reentering starts a fresh teaching and latch lifetime', async () => {
  const f = fixture();
  isNotice(await f.post(SHAPE), 'shape');
  const old = f.providers.get(f.agent);
  f.agent.ctx.preset = 'default';
  await f.ctx.emit('session/event', f.agent.session, { type: 'agent-preset/selected' });
  assert.equal(f.providers.size, 0);
  assert.equal(f.agent.ctx.count(), 0);
  assert.equal(old.provide(), undefined);
  f.agent.ctx.preset = 'ptc-lean';
  await f.ctx.emit('session/event', f.agent.session, { type: 'agent-preset/selected' });
  assert.ok(f.providers.get(f.agent).provide());
  isNotice(await f.post(SHAPE), 'shape');
});

test('plugin unload releases every agent registration and invalidates retained providers', async () => {
  const f = fixture();
  const peer = f.add();
  await f.ctx.emit('agent/created', { agent: peer });
  const retained = [...f.providers.values()];
  f.unload();
  assert.equal(f.providers.size, 0);
  assert.equal(f.agent.ctx.count(), 0);
  assert.equal(peer.ctx.count(), 0);
  for (const provider of retained) assert.equal(provider.provide(), undefined);
  const late = f.add();
  await f.ctx.emit('agent/created', { agent: late });
  assert.equal(late.ctx.count(), 0);
});

test('disabled OPS files suppress teaching and corrections without consuming latch state', async () => {
  const f = fixture();
  const provider = f.providers.get(f.agent);
  f.agent.files = false;
  assert.equal(provider.provide(), undefined);
  const decision = { kind: 'accept', value: 42 };
  assert.equal(await f.post(PLAN, { decision }), decision);
  f.agent.files = true;
  assert.ok(provider.provide());
  isNotice(await f.post(PLAN), 'plan');
});

for (const action of ['abort', 'unload', 'dispose', 'leave preset', 'disable files']) {
  test(`${action} while loadUserMessage is pending cannot append a context`, async () => {
    const entered = deferred();
    const loader = deferred();
    let created = 0;
    const f = fixture({ loadUserMessage: () => { entered.resolve(); return loader.promise; } });
    const controller = new AbortController();
    const decision = { kind: 'accept', value: 'original' };
    const pending = f.post(PLAN, { exec: { signal: controller.signal }, decision });
    await entered.promise;
    if (action === 'abort') controller.abort();
    if (action === 'unload') f.unload();
    if (action === 'dispose') await f.ctx.emit('agent/disposed', { agent: f.agent });
    if (action === 'leave preset') {
      f.agent.ctx.preset = 'default';
      await f.ctx.emit('session/event', f.agent.session, { type: 'agent-preset/selected' });
    }
    if (action === 'disable files') f.agent.files = false;
    loader.resolve((data) => { created++; return { role: 'user', ...data }; });
    assert.equal(await pending, decision);
    assert.equal(created, 0);
  });
}

test('another agent changing turns cannot reset this agent\'s correction locks', async () => {
  const f = fixture();
  const peer = f.add();
  await f.ctx.emit('agent/created', { agent: peer });
  await f.turn(1);
  await f.turn(1, peer);
  isNotice(await f.post(SHAPE), 'shape');
  await f.turn(2, peer);
  const decision = { kind: 'accept', value: 'still latched' };
  assert.equal(await f.post(SHAPE, { decision }), decision);
  isNotice(await f.post(SHAPE, { target: peer }), 'shape');
});

test('a loader from the old preset lifetime cannot deliver after the same agent reattaches', async () => {
  const entered = deferred();
  const loader = deferred();
  const f = fixture({ loadUserMessage: () => { entered.resolve(); return loader.promise; } });
  const decision = { kind: 'accept', value: 'old lifetime' };
  const pending = f.post(PLAN, { decision });
  await entered.promise;
  f.agent.ctx.preset = 'default';
  await f.ctx.emit('session/event', f.agent.session, { type: 'agent-preset/selected' });
  f.agent.ctx.preset = 'ptc-lean';
  await f.ctx.emit('session/event', f.agent.session, { type: 'agent-preset/selected' });
  loader.resolve((data) => ({ role: 'user', ...data }));
  assert.equal(await pending, decision);
  isNotice(await f.post(PLAN), 'plan');
  assert.ok(f.providers.get(f.agent).provide());
});

for (const failure of ['load', 'create message']) {
  test(`${failure} failure warns once and returns the original decision`, async () => {
    const error = new Error('delivery failed');
    const f = fixture({ loadUserMessage: failure === 'load' ? async () => { throw error; }
      : async () => () => { throw error; } });
    const decision = { kind: 'accept', value: { intact: true }, additionalContexts: [{ role: 'user', content: [] }] };
    assert.equal(await f.post(PLAN, { decision }), decision);
    assert.equal(f.warnings.length, 1);
    assert.match(f.warnings[0], /delivery failed/);
    assert.ok(f.providers.get(f.agent).provide(), 'failed correction cannot acknowledge teaching');
  });
}

test('teaching replaces the loader lesson when ops_load_sdk is absent and ops_discover_tool is resident', () => {
  const f = fixture({ loader: false });
  const teaching = f.providers.get(f.agent).provide();
  assert.match(teaching, /# Batch tool calls/);
  assert.match(teaching, /ops_discover_tool/);
  assert.ok(!teaching.includes('ops_load_sdk'), 'unreachable ops_load_sdk must not be taught');
});

test('teaching in a loader scope with resident ops_inspect_local_file keeps the upstream lesson', () => {
  const f = fixture({ loader: true, disabledTools: ['ops_glob', 'ops_grep', 'ops_edit_file', 'ops_bash', 'ops_discover_tool', 'ops_tool_info'] });
  const teaching = f.providers.get(f.agent).provide();
  assert.equal(teaching, fs.readFileSync(new URL('../prompts/batching-guidance.md', import.meta.url), 'utf8').trim());
  assert.match(teaching, /# Batch tool calls/);
  assert.match(teaching, /ops_load_sdk/);
});

test('bypass notice names only file APIs reachable in scope', async () => {
  const f = fixture({ loader: false, disabledTools: ['ops_edit_file'] });
  const first = await f.post(BYPASS);
  isNotice(first, 'bypass');
  assert.match(text(first), /ops_glob/);
  assert.match(text(first), /ops_inspect_local_file/);
  assert.doesNotMatch(text(first), /ops_edit_file/);
  f.agent.disabledTools.delete('ops_edit_file');
  await f.turn(1);
  const second = await f.post(BYPASS);
  isNotice(second, 'bypass');
  assert.match(text(second), /ops_edit_file/);
});

test('reads registrations.getAll on DSH 0.3 PTC roots where tools.get returns only run_code', async () => {
  const owner = {};
  const host = events();
  const providers = new Map();
  const agent = { ctx: Object.assign(events(), { preset: 'ptc-lean' }), scope: owner, session: {} };
  const admitted = new Set(['ops_inspect_local_file', 'ops_glob', 'ops_discover_tool']);
  const ctx = {
    ...host,
    agents: { list: () => [agent] },
    agentPresets: { composedPreset: (agentCtx) => agentCtx.preset },
    tools: {
      get: (name) => name === 'run_code' ? { name } : undefined,
      registrations: { getAll: (target) => target === agent ? [...admitted].map((name) => ({ name })) : [] },
    },
    get(key) {
      if (key === 'ptcRuntime') return { executionInstructions: 'Use inspect(...values) to display output.' };
      if (key === 'sandboxPolicy') return { resolve: () => ({ mode: 'danger-full-access' }) };
      return undefined;
    },
    logger: { warn: () => {} },
    effect() {},
  };
  mountGuidance(ctx, {
    scopeOf: () => owner,
    scopeChainOf: (target) => [target.scope],
    registerStepTailProvider(_ctx, target, provider) {
      providers.set(target, provider);
      return () => providers.delete(target);
    },
    loadUserMessage: async () => (data) => ({ role: 'user', ...data }),
  });
  const teaching = providers.get(agent).provide();
  assert.match(teaching, /# Batch tool calls/);
  assert.match(teaching, /current mode: danger-full-access/);
  assert.match(teaching, /ops_discover_tool/);
  assert.ok(!teaching.includes('ops_load_sdk'));
  const decision = await agent.ctx.waterfall('tools/post-execute', [
    { agent, name: 'run_code', arguments: { code: BYPASS }, signal: new AbortController().signal },
    { isError: false, content: [] },
  ], { kind: 'accept', value: 'ok' });
  isNotice(decision, 'bypass');
  assert.match(text(decision), /ops_glob/);
  assert.doesNotMatch(text(decision), /ops_edit_file/);
  admitted.delete('ops_inspect_local_file');
  assert.equal(providers.get(agent).provide(), undefined);
});

test('apply stays inactive without throwing or warning when optional dsh-ops is not installed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptc-lean-no-ops-'));
  try {
    fs.copyFileSync(new URL('../ops-batching.js', import.meta.url), path.join(dir, 'ops-batching.js'));
    fs.cpSync(new URL('../vendor/dsh-ops', import.meta.url), path.join(dir, 'vendor/dsh-ops'), { recursive: true });
    const { apply } = await import(pathToFileURL(path.join(dir, 'ops-batching.js')).href);
    const warnings = [];
    await apply({ logger: { warn: (message) => warnings.push(message) } });
    assert.deepEqual(warnings, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
