import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SKILLS, ENTERABLE, MAX_LEVEL, emptyState, setLevel, toggleTask, setRegions,
  parseTaskIds, exportState, importState, parseState, loadState, saveState,
} from '../src/player-state.mjs';

function memStorage(seed) {
  const map = new Map(seed ? [['eqleague:state', seed]] : []);
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
  };
}

test('there are 29 real skills', () => {
  assert.equal(SKILLS.length, 29);
  assert.ok(SKILLS.includes('Necromancy'));
  assert.ok(!SKILLS.includes('Combat'));
  assert.ok(!SKILLS.includes('Total level'));
});

test('Combat is enterable even though it is not a skill', () => {
  assert.ok(ENTERABLE.includes('Combat'));
  assert.equal(ENTERABLE.length, 30);
  assert.equal(setLevel(emptyState(), 'Combat', 152).levels.Combat, 152);
});

test('the level ceiling admits combat 152 and Invention 150', () => {
  assert.equal(MAX_LEVEL, 152);
  assert.equal(setLevel(emptyState(), 'Invention', 150).levels.Invention, 150);
  assert.throws(() => setLevel(emptyState(), 'Slayer', 153), /Slayer/);
});

test('empty state starts with the three always-unlocked regions', () => {
  const s = emptyState();
  assert.deepEqual(s.levels, {});
  assert.deepEqual(s.completedIds, []);
  assert.deepEqual(s.regions, ['Global', 'Misthalin', 'Havenhythe']);
});

test('setLevel records a level', () => {
  assert.equal(setLevel(emptyState(), 'Slayer', 73).levels.Slayer, 73);
});

test('setLevel does not mutate the original state', () => {
  const before = emptyState();
  setLevel(before, 'Slayer', 73);
  assert.deepEqual(before.levels, {});
});

test('setLevel rejects an unknown skill', () => {
  assert.throws(() => setLevel(emptyState(), 'Sailing', 50), /Sailing/);
});

test('setLevel rejects an out-of-range level', () => {
  assert.throws(() => setLevel(emptyState(), 'Slayer', 0), /Slayer/);
  assert.throws(() => setLevel(emptyState(), 'Slayer', 999), /Slayer/);
});

test('setLevel rejects a non-integer level', () => {
  assert.throws(() => setLevel(emptyState(), 'Slayer', 73.5), /Slayer/);
  assert.throws(() => setLevel(emptyState(), 'Slayer', 'abc'), /Slayer/);
});

test('toggleTask adds then removes', () => {
  const on = toggleTask(emptyState(), 482);
  assert.deepEqual(on.completedIds, [482]);
  assert.deepEqual(toggleTask(on, 482).completedIds, []);
});

test('toggleTask keeps ids unique and sorted', () => {
  let s = emptyState();
  for (const id of [900, 12, 900, 3]) s = toggleTask(s, id);
  assert.deepEqual(s.completedIds, [3, 12]);
});

test('toggleTask accepts id 0', () => {
  assert.deepEqual(toggleTask(emptyState(), 0).completedIds, [0]);
});

test('setRegions always keeps the default-unlocked regions', () => {
  const s = setRegions(emptyState(), ['Desert']);
  assert.ok(s.regions.includes('Global'));
  assert.ok(s.regions.includes('Misthalin'));
  assert.ok(s.regions.includes('Havenhythe'));
  assert.ok(s.regions.includes('Desert'));
});

test('parseTaskIds accepts commas, spaces and newlines', () => {
  assert.deepEqual(parseTaskIds('482, 483\n1200 7'), [7, 482, 483, 1200]);
});

test('parseTaskIds dedupes and sorts', () => {
  assert.deepEqual(parseTaskIds('9,9,1'), [1, 9]);
});

test('parseTaskIds returns empty for empty input', () => {
  assert.deepEqual(parseTaskIds(''), []);
  assert.deepEqual(parseTaskIds('   '), []);
});

test('importState drops unknown skills and out-of-range levels', () => {
  const s = importState(JSON.stringify({
    levels: { Slayer: 73, Sailing: 50, Magic: 999 },
    completedIds: [5, 5, -1, 2.5, 3],
    regions: ['Desert', 42],
  }));
  assert.deepEqual(s.levels, { Slayer: 73 });
  assert.deepEqual(s.completedIds, [3, 5]);
  assert.ok(s.regions.includes('Desert'));
  assert.ok(!s.regions.includes(42));
});

test('export then import round-trips', () => {
  let s = setLevel(emptyState(), 'Slayer', 73);
  s = toggleTask(s, 482);
  s = setRegions(s, ['Desert']);
  assert.deepEqual(importState(exportState(s)), s);
});

// The Import button must reject anything that is not shaped like an exported
// state. Unlike importState (below), which loadState uses to salvage what it
// can from corrupted localStorage, parseState refuses to silently manufacture
// emptyState() from valid-but-unrelated JSON - that would wipe every
// hand-entered level and completion with a success message and no undo.
test('parseState throws for junk JSON but succeeds on an exportState round-trip', () => {
  for (const junk of ['{}', '[]', 'null', '123', '"hello"', '{"foo":1}']) {
    assert.throws(() => parseState(junk), `expected parseState to throw for ${junk}`);
  }
  let s = setLevel(emptyState(), 'Slayer', 73);
  s = toggleTask(s, 482);
  s = setRegions(s, ['Desert']);
  assert.deepEqual(parseState(exportState(s)), s);
});

// loadState's salvage behaviour must stay exactly as permissive as before:
// importState is not the function that changed, parseState is a new, stricter
// sibling used only by the Import button.
test('importState (permissive) still returns emptyState() for junk', () => {
  for (const junk of ['{}', '[]', 'null', '123', '"hello"', '{"foo":1}']) {
    assert.deepEqual(importState(junk), emptyState(), `expected emptyState() for ${junk}`);
  }
});

test('loadState returns empty state when storage is empty', () => {
  assert.deepEqual(loadState(memStorage()), emptyState());
});

test('loadState survives malformed stored JSON', () => {
  assert.deepEqual(loadState(memStorage('{not json')), emptyState());
});

test('saveState then loadState preserves the state', () => {
  const storage = memStorage();
  const s = toggleTask(setLevel(emptyState(), 'Magic', 81), 482);
  saveState(storage, s);
  assert.deepEqual(loadState(storage), s);
});
