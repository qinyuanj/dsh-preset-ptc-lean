// Mounted inside ptc-lean so the empty section shadows the global opener here only.
// The persona prefix, first-party guidance and runtime context stay untouched.
export const name = 'ptc-lean-hide-harness-identity';
export const inject = ['systemPrompt'];

export function apply(ctx) {
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'harness:identity',
    order: ctx.systemPrompt.getSectionOrder('HARNESS_IDENTITY'),
    text: '',
  }));
}
