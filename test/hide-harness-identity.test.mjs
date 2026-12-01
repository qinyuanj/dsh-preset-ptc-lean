import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, inject } from '../hide-harness-identity.js';

test('shadows the harness identity opener in the owning scope', () => {
  const sections = [];
  let dispose;
  const ctx = {
    systemPrompt: {
      getSectionOrder: (name) => {
        assert.equal(name, 'HARNESS_IDENTITY');
        return -1000;
      },
      section: (section) => {
        sections.push(section);
        return () => { sections.length = 0; };
      },
    },
    effect: (factory) => { dispose = factory(); },
  };
  assert.deepEqual(inject, ['systemPrompt']);
  apply(ctx);
  assert.deepEqual(sections, [{ name: 'harness:identity', order: -1000, text: '' }]);
  dispose();
  assert.equal(sections.length, 0);
});
