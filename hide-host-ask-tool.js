// Mounted inside ptc-lean so the restriction belongs to that preset's scope.
// Filtering prompt presentation cannot remove tools from PTC program bindings.
export const name = 'ptc-lean-hide-host-ask-tool';
export const inject = ['tools'];

export function apply(ctx) {
  // Web need not provide a global ask tool; restrict rejects unknown names.
  const hasAsk = typeof ctx.tools.registered === 'function'
    ? ctx.tools.registered('ask_user_question')
    : ctx.tools.get('ask_user_question');
  if (!hasAsk) return;
  ctx.effect(() => ctx.tools.restrict({ deny: ['ask_user_question'] }));
}
