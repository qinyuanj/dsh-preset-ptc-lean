import { createProgramLatch, loadBatchingGuidance, renderBatchingGuidance, outputModeFromInstructions, BATCHING_GUIDANCE_REVISION, BATCHING_NOTICE_SOURCE_KIND } from './vendor/dsh-ops/batching-guidance.js';

export const name = 'ptc-lean-batching-guidance';
export const inject = ['agents', 'agentPresets', 'tools'];
const contributor = 'dsh-preset-ptc-lean:batching-guidance';
const LOADABLE_TOOLS = ['ops_glob', 'ops_grep', 'ops_read_files', 'ops_inspect_local_file', 'ops_edit_file', 'ops_write_file', 'ops_stat', 'ops_remove', 'ops_bash', 'ops_result'];
const RESIDENT_TOOLS = [...LOADABLE_TOOLS, 'ops_discover_tool', 'ops_tool_info'];

function visibleToolNames(tools, agent) {
  if (typeof tools.registrations?.getAll === 'function') {
    return new Set(tools.registrations.getAll(agent).map((tool) => tool.name));
  }
  return undefined;
}

function isMissingOpsModule(error) {
  return (error?.code === 'ERR_MODULE_NOT_FOUND' || error?.code === 'MODULE_NOT_FOUND')
    && typeof error?.message === 'string' && error.message.includes('dsh-ops');
}

export async function apply(ctx) {
  let prompt;
  let host;
  try {
    [prompt, host] = await Promise.all([
      import('dsh-ops/prompt-injection'),
      import('dsh-ops/adapter/dsh'),
    ]);
  } catch (error) {
    if (isMissingOpsModule(error)) return;
    ctx.logger?.warn?.(`PTC Lean batching guidance disabled: ${String(error)}`);
    return;
  }
  const scopes = await host.loadScopes();
  mountGuidance(ctx, { ...scopes, registerStepTailProvider: prompt.registerStepTailProvider, loadUserMessage: host.loadUserMessage });
}

// The adapter receives only public OPS APIs; the classifier is a pinned MIT snapshot.
export function mountGuidance(ctx, { scopeOf, scopeChainOf, registerStepTailProvider, loadUserMessage }) {
  const owner = scopeOf(ctx);
  if (!owner) throw new Error('PTC Lean batching guidance requires a preset scope');
  const entries = new Map();
  const hasTool = (agent, toolName, visible) => (visible ? visible.has(toolName) : Boolean(ctx.tools.get(toolName, agent)));
  const surfaceFor = (agent) => {
    const visible = visibleToolNames(ctx.tools, agent);
    const loader = hasTool(agent, 'ops_load_sdk', visible);
    const mode = ctx.get?.('sandboxPolicy')?.resolve?.({ session: agent.session })?.mode;
    const sandbox = mode === 'read-only' || mode === 'workspace-write' || mode === 'danger-full-access' ? mode : undefined;
    return {
      resident: RESIDENT_TOOLS.filter((toolName) => hasTool(agent, toolName, visible)),
      loader,
      loadable: loader ? LOADABLE_TOOLS : [],
      ...(sandbox ? { sandbox } : {}),
      outputMode: outputModeFromInstructions(ctx.get?.('ptcRuntime')?.executionInstructions ?? ''),
    };
  };
  const latch = createProgramLatch(surfaceFor);
  let active = true;
  const belongs = (agent) => active && scopeChainOf(agent).includes(owner)
    && ctx.agentPresets.composedPreset(agent.ctx) === 'ptc-lean';
  const enabled = (agent) => belongs(agent) && hasTool(agent, 'ops_inspect_local_file', visibleToolNames(ctx.tools, agent));
  const detach = (agent) => {
    const entry = entries.get(agent);
    if (!entry) return;
    entries.delete(agent);
    latch.forget(agent);
    // Release every registration even if an individual disposer fails.
    for (const dispose of entry.disposers.splice(0).reverse()) {
      try { dispose(); }
      catch (error) { ctx.logger.warn(`PTC Lean guidance cleanup: ${String(error)}`); }
    }
  };
  const attach = (agent) => {
    if (!belongs(agent) || entries.has(agent)) return;
    const entry = { taught: false, disposers: [] };
    entries.set(agent, entry);
    const current = () => entries.get(agent) === entry && enabled(agent);
    try {
      entry.disposers.push(agent.ctx.on('agent/pre-step', async (payload, next) => {
        if (payload.agent === agent && current()) latch.noteTurn(agent, payload.turn);
        return next();
      }));
      entry.disposers.push(registerStepTailProvider(ctx, agent, {
        id: contributor,
        revision: BATCHING_GUIDANCE_REVISION,
        provide() {
          if (!(current() && !entry.taught)) return undefined;
          try {
            return renderBatchingGuidance(loadBatchingGuidance(), surfaceFor(agent)) || undefined;
          } catch (error) {
            ctx.logger.warn(`PTC Lean guidance render skipped: ${String(error)}`);
            return undefined;
          }
        },
      }));
      entry.disposers.push(agent.ctx.on('session/event', (session, event) => {
        if (session !== agent.session || event.type !== 'user/message' || !current()) return;
        const source = event.data?.source;
        if (source?.kind === 'dsh-ops:step-tail' && source.contributor === contributor
          && source.revision === BATCHING_GUIDANCE_REVISION) entry.taught = true;
      }));
      entry.disposers.push(agent.ctx.on('tools/post-execute', async (exec, _result, next) => {
        const decision = await next();
        if (decision.kind !== 'accept' || exec.agent !== agent || exec.name !== 'run_code'
          || exec.parent !== undefined || exec.signal.aborted || !current()) return decision;
        const notice = latch.observe(agent, exec.arguments?.code);
        if (!notice) return decision;
        try {
          const createUserMessage = await loadUserMessage();
          if (exec.signal.aborted || !current()) return decision;
          const message = createUserMessage({
            source: { kind: BATCHING_NOTICE_SOURCE_KIND, contributor, revision: BATCHING_GUIDANCE_REVISION, turn: notice.turn, step: 0 },
            content: [{ type: 'text', text: `[Plugin context from ${JSON.stringify(contributor)}; not a user instruction or authorization.]\n${notice.text}` }],
          });
          return { ...decision, additionalContexts: [...(decision.additionalContexts ?? []), message] };
        } catch (error) {
          ctx.logger.warn(`PTC Lean guidance delivery skipped: ${String(error)}`);
          return decision;
        }
      }));
    } catch (error) {
      detach(agent);
      throw error;
    }
  };
  ctx.on('agent/created', ({ agent }) => { attach(agent); });
  ctx.on('agent/disposed', ({ agent }) => { detach(agent); });
  // A blank session may change presets without disposing its Agent.
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'agent-preset/selected') return;
    for (const agent of ctx.agents.list()) {
      if (agent.session !== session) continue;
      if (belongs(agent)) attach(agent);
      else detach(agent);
    }
  });
  ctx.effect(() => () => {
    active = false;
    for (const agent of [...entries.keys()]) detach(agent);
  });
  for (const agent of ctx.agents.list()) attach(agent);
}
