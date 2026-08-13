import { test } from 'node:test';
import assert from 'node:assert/strict';
import { almostThere } from '../src/almost-there.mjs';
import { DEFAULT_WEIGHTS } from '../src/config.mjs';

const ctx = {
  levels: { Slayer: 71, Mining: 50 },
  completedIds: new Set([99]),
  regions: ['Global'],
  weights: DEFAULT_WEIGHTS,
  pointsVsCount: 0,
  blessingHunt: false,
};

const mk = (over = {}) => ({
  id: 1, name: 'x', tier: 'hard', points: 80, region: 'Global',
  blessing: false, skills: [], hasOther: false, ...over,
});

test('groups tasks blocked by one skill within the gap', () => {
  const out = almostThere([
    mk({ id: 2, skills: [{ skill: 'Slayer', level: 73 }] }),
    mk({ id: 3, skills: [{ skill: 'Slayer', level: 72 }] }),
  ], ctx);
  assert.equal(out.length, 1);
  assert.equal(out[0].skill, 'Slayer');
  assert.equal(out[0].have, 71);
  assert.equal(out[0].need, 73);
  assert.equal(out[0].gap, 2);
  assert.equal(out[0].taskCount, 2);
  assert.equal(out[0].totalPoints, 160);
});

test('excludes tasks beyond the gap', () => {
  const out = almostThere([mk({ id: 2, skills: [{ skill: 'Slayer', level: 99 }] })], ctx);
  assert.deepEqual(out, []);
});

test('excludes tasks blocked by more than one skill', () => {
  const out = almostThere([mk({
    id: 2, skills: [{ skill: 'Slayer', level: 72 }, { skill: 'Mining', level: 52 }],
  })], ctx);
  assert.deepEqual(out, []);
});

test('counts a task blocked by one skill even when another is already met', () => {
  const out = almostThere([mk({
    id: 2, skills: [{ skill: 'Slayer', level: 72 }, { skill: 'Mining', level: 50 }],
  })], ctx);
  assert.equal(out.length, 1);
  assert.equal(out[0].skill, 'Slayer');
});

test('excludes completed tasks', () => {
  const out = almostThere([mk({ id: 99, skills: [{ skill: 'Slayer', level: 72 }] })], ctx);
  assert.deepEqual(out, []);
});

test('excludes locked regions', () => {
  const out = almostThere([mk({
    id: 2, region: 'Desert', skills: [{ skill: 'Slayer', level: 72 }],
  })], ctx);
  assert.deepEqual(out, []);
});

test('sorts groups by total points descending', () => {
  const out = almostThere([
    mk({ id: 2, points: 10, tier: 'easy', skills: [{ skill: 'Slayer', level: 72 }] }),
    mk({ id: 3, points: 200, tier: 'elite', skills: [{ skill: 'Mining', level: 51 }] }),
  ], ctx);
  assert.deepEqual(out.map((g) => g.skill), ['Mining', 'Slayer']);
});

test('skips requirements whose level cannot be determined', () => {
  const out = almostThere([mk({ id: 2, skills: [{ skill: 'Combat', level: 152 }] })], ctx);
  assert.deepEqual(out, []);
});

test('reports the highest level needed to unlock the whole group', () => {
  const out = almostThere([
    mk({ id: 2, skills: [{ skill: 'Slayer', level: 72 }] }),
    mk({ id: 3, skills: [{ skill: 'Slayer', level: 74 }] }),
  ], ctx);
  assert.equal(out[0].need, 74);
  assert.equal(out[0].gap, 3);
});
