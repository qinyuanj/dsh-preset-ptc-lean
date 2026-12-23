import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, inject } from '../hide-host-ask-tool.js';

test('restricts a host ask tool in the owning scope and releases it on unload', () => {
  const globalTools = new Map(['read', 'ask_user_question'].map((name) => [name, { name }]));
  const denied = new Set();
  let dispose;
  const ctx = {
    tools: {
      get: (name) => globalTools.get(name),
      restrict: ({ deny }) => {
        for (const name of deny) denied.add(name);
        return () => { for (const name of deny) denied.delete(name); };
      },
    },
    effect: (factory) => { dispose = factory(); },
  };
  assert.deepEqual(inject, ['tools']);
  apply(ctx);
  assert.deepEqual([...denied], ['ask_user_question']);
  assert.ok(globalTools.has('ask_user_question'), 'does not remove the global registration');
  assert.ok(!denied.has('read'));
  dispose();
  assert.equal(denied.size, 0);
});

test('activates without a host ask tool instead of restricting an unknown name', () => {
  apply({
    tools: {
      get: () => undefined,
      restrict: () => assert.fail('unknown names must not be restricted'),
    },
    effect: () => assert.fail('no restriction effect is needed'),
  });
});

test('reads registered() on DSH 0.3 hosts where root get() only resolves run_code', () => {
  const denied = new Set();
  apply({
    tools: {
      get: () => undefined,
      registered: (name) => name === 'ask_user_question' ? { name } : undefined,
      restrict: ({ deny }) => {
        for (const name of deny) denied.add(name);
        return () => { for (const name of deny) denied.delete(name); };
      },
    },
    effect: (factory) => factory(),
  });
  assert.deepEqual([...denied], ['ask_user_question']);
});
