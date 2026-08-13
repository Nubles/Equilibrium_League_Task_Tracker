import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveLevel, meetsRequirements, unmetRequirements } from '../src/levels.mjs';

const levels = { Attack: 70, Slayer: 60, Herblore: 80 };

test('reads a real skill', () => {
  assert.equal(effectiveLevel('Attack', levels), 70);
});

test('missing skill counts as level 1', () => {
  assert.equal(effectiveLevel('Runecrafting', levels), 1);
});

test('Total level sums real skills, flooring unentered ones at 1', () => {
  // 70 + 60 + 80 for the 3 entered skills, plus 1 for each of the other 26.
  assert.equal(effectiveLevel('Total level', levels), 236);
});

test('Combat is null when absent', () => {
  assert.equal(effectiveLevel('Combat', levels), null);
});

test('Combat is read when present', () => {
  assert.equal(effectiveLevel('Combat', { ...levels, Combat: 100 }), 100);
});

test('"Combat level" is an alias for Combat', () => {
  assert.equal(effectiveLevel('Combat level', { ...levels, Combat: 100 }), 100);
  assert.equal(effectiveLevel('Combat level', levels), null);
});

test('Total level excludes Combat pseudo-skill', () => {
  assert.equal(effectiveLevel('Total level', { ...levels, Combat: 100 }), 236);
});

test('task with no requirements is always met', () => {
  assert.equal(meetsRequirements({ skills: [] }, levels), true);
});

test('met when level is equal', () => {
  assert.equal(meetsRequirements({ skills: [{ skill: 'Slayer', level: 60 }] }, levels), true);
});

test('unmet when level is below', () => {
  assert.equal(meetsRequirements({ skills: [{ skill: 'Slayer', level: 61 }] }, levels), false);
});

test('all requirements must be met', () => {
  const task = { skills: [{ skill: 'Attack', level: 70 }, { skill: 'Slayer', level: 99 }] };
  assert.equal(meetsRequirements(task, levels), false);
});

test('undeterminable requirement is never met', () => {
  assert.equal(meetsRequirements({ skills: [{ skill: 'Combat', level: 152 }] }, levels), false);
});

test('unmetRequirements reports the gap', () => {
  const task = { skills: [{ skill: 'Slayer', level: 65 }, { skill: 'Attack', level: 70 }] };
  assert.deepEqual(unmetRequirements(task, levels),
    [{ skill: 'Slayer', level: 65, have: 60 }]);
});

test('undeterminable requirement reports have as null, not 0', () => {
  const task = { skills: [{ skill: 'Combat', level: 152 }] };
  assert.deepEqual(unmetRequirements(task, levels),
    [{ skill: 'Combat', level: 152, have: null }]);
});

test('Total level ignores non-numeric entries', () => {
  assert.equal(effectiveLevel('Total level', { ...levels, note: 'ignore me' }), 236);
});

// Fix for the worst failure mode this app has: a floored-at-1 individual skill
// but a Total-level sum that only counted skills actually present would
// under-report Total level and hide tasks the player genuinely qualifies for.
test('Total level floors every unentered skill at 1, and rises as more are entered', () => {
  const two = effectiveLevel('Total level', { Attack: 99, Slayer: 99 });
  assert.equal(two, 225);
  const three = effectiveLevel('Total level', { Attack: 99, Slayer: 99, Mining: 50 });
  // Mining rises from the floor of 1 to 50: Total level should rise by 49.
  assert.equal(three - two, 49);
});
