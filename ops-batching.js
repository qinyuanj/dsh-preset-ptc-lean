import { createProgramLatch, loadBatchingGuidance, BATCHING_GUIDANCE_REVISION } from './vendor/dsh-ops/batching-guidance.js';

export const name = 'ptc-lean-batching-guidance';
export const inject = ['agents', 'agentPresets', 'tools'];
const contributor = 'dsh-preset-ptc-lean:batching-guidance';

export async function apply(ctx) {
  const [prompt, host] = await Promise.all([
    import('dsh-ops/prompt-injection'),
    import('dsh-ops/adapter/dsh'),
  ]);
  const scopes = await host.loadScopes();
  mountGuidance(ctx, { ...scopes, registerStepTailProvider: prompt.registerStepTailProvider, loadUserMessage: host.loadUserMessage });
}

// The adapter receives only public OPS APIs; the classifier is a pinned MIT snapshot.
export function mountGuidance(ctx, { scopeOf, scopeChainOf, registerStepTailProvider, loadUserMessage }) {
  const owner = scopeOf(ctx);
  if (!owner) throw new Error('PTC Lean batching guidance requires a preset scope');
  const entries = new Map();
  const latch = createProgramLatch();
  let active = true;
  const belongs = (agent) => active && scopeChainOf(agent).includes(owner)
    && ctx.agentPresets.composedPreset(agent.ctx) === 'ptc-lean';
  const enabled = (agent) => belongs(agent) && Boolean(ctx.tools.get('ops_inspect_local_file', agent));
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
        provide() { return current() && !entry.taught ? loadBatchingGuidance() || undefined : undefined; },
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
            source: { kind: 'dsh-ops:step-tail', contributor, revision: BATCHING_GUIDANCE_REVISION, turn: notice.turn, step: 0 },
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
