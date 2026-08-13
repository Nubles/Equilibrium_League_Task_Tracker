import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { tasks } = JSON.parse(
  readFileSync(new URL('../data/tasks.json', import.meta.url), 'utf8'));

test('has exactly 1152 tasks', () => {
  assert.equal(tasks.length, 1152);
});

test('tier distribution matches the wiki', () => {
  const counts = {};
  for (const t of tasks) counts[t.tier] = (counts[t.tier] || 0) + 1;
  assert.deepEqual(counts,
    { easy: 243, medium: 289, hard: 276, elite: 307, master: 37 });
});

test('total points on the board is 109380', () => {
  assert.equal(tasks.reduce((a, t) => a + t.points, 0), 109380);
});

// Note `>= 0`, not `> 0`: the Leagues tutorial task genuinely has id=0.
test('every task has a unique numeric id', () => {
  const ids = new Set(tasks.map((t) => t.id));
  assert.equal(ids.size, 1152);
  assert.ok(tasks.every((t) => Number.isInteger(t.id) && t.id >= 0));
});

test('every task has a known region', () => {
  const known = new Set(['Global', 'Misthalin', 'Havenhythe', 'Karamja',
    'Asgarnia', 'Kandarin', 'Fremennik', 'Wilderness', 'Desert',
    'Morytania', 'Tirannwn', 'Anachronia']);
  const bad = tasks.filter((t) => !known.has(t.region));
  assert.deepEqual(bad.map((t) => t.region), []);
});

test('55 blessing tasks', () => {
  assert.equal(tasks.filter((t) => t.blessing).length, 55);
});

test('621 tasks carry skill requirements', () => {
  assert.equal(tasks.filter((t) => t.skills.length > 0).length, 621);
});

test('no task has an empty name', () => {
  assert.ok(tasks.every((t) => t.name.length > 0));
});
