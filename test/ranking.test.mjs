import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCandidate, taskEffort, scoreTask, rankTasks } from '../src/ranking.mjs';
import { DEFAULT_WEIGHTS } from '../src/config.mjs';

const baseCtx = {
  levels: { Slayer: 60, Attack: 99 },
  completedIds: new Set([1]),
  regions: ['Global', 'Misthalin'],
  weights: DEFAULT_WEIGHTS,
  pointsVsCount: 0,
  blessingHunt: false,
};

const mk = (over = {}) => ({
  id: 2, name: 'x', tier: 'easy', points: 10, region: 'Global',
  blessing: false, skills: [], hasOther: false, ...over,
});

test('excludes completed tasks', () => {
  assert.equal(isCandidate(mk({ id: 1 }), baseCtx), false);
});

test('excludes locked regions', () => {
  assert.equal(isCandidate(mk({ region: 'Desert' }), baseCtx), false);
});

test('includes unlocked regions', () => {
  assert.equal(isCandidate(mk({ region: 'Misthalin' }), baseCtx), true);
});

test('excludes under-levelled tasks', () => {
  assert.equal(isCandidate(mk({ skills: [{ skill: 'Slayer', level: 61 }] }), baseCtx), false);
});

test('includes exactly-met requirements', () => {
  assert.equal(isCandidate(mk({ skills: [{ skill: 'Slayer', level: 60 }] }), baseCtx), true);
});

test('effort follows the tier base', () => {
  assert.equal(taskEffort(mk({ tier: 'easy' }), baseCtx), 1);
  assert.equal(taskEffort(mk({ tier: 'hard' }), baseCtx), 6);
});

test('item requirements raise effort', () => {
  assert.equal(taskEffort(mk({ hasOther: true }), baseCtx), 1.35);
});

test('overshooting a requirement lowers effort', () => {
  const tight = taskEffort(mk({ skills: [{ skill: 'Attack', level: 99 }] }), baseCtx);
  const loose = taskEffort(mk({ skills: [{ skill: 'Attack', level: 50 }] }), baseCtx);
  assert.equal(tight, 1);
  assert.ok(loose < tight);
  assert.ok(loose >= DEFAULT_WEIGHTS.stretchFloor);
});

test('score is value divided by effort', () => {
  const r = scoreTask(mk({ tier: 'hard', points: 80 }), baseCtx);
  assert.equal(r.effort, 6);
  assert.equal(r.value, 80);
  assert.ok(Math.abs(r.score - 80 / 6) < 1e-9);
});

test('pointsVsCount=1 makes every task worth the same', () => {
  const ctx = { ...baseCtx, pointsVsCount: 1 };
  assert.equal(scoreTask(mk({ tier: 'easy', points: 10 }), ctx).value,
    DEFAULT_WEIGHTS.countValue);
  assert.equal(scoreTask(mk({ tier: 'master', points: 400 }), ctx).value,
    DEFAULT_WEIGHTS.countValue);
});

test('pointsVsCount=1 ranks the cheapest task first', () => {
  const ctx = { ...baseCtx, pointsVsCount: 1 };
  const ranked = rankTasks(
    [mk({ id: 2, tier: 'master', points: 400 }), mk({ id: 3, tier: 'easy', points: 10 })], ctx);
  assert.equal(ranked[0].id, 3);
});

test('pointsVsCount=0 ranks by points per effort', () => {
  const ranked = rankTasks(
    [mk({ id: 2, tier: 'easy', points: 10 }), mk({ id: 3, tier: 'elite', points: 200 })], baseCtx);
  assert.equal(ranked[0].id, 3);
});

test('blessing hunt boosts blessing tasks', () => {
  const ctx = { ...baseCtx, blessingHunt: true };
  const plain = scoreTask(mk({ id: 2 }), ctx).score;
  const bless = scoreTask(mk({ id: 3, blessing: true }), ctx).score;
  assert.ok(Math.abs(bless - plain * DEFAULT_WEIGHTS.blessingBoost) < 1e-9);
});

test('rankTasks drops non-candidates', () => {
  const ranked = rankTasks(
    [mk({ id: 1 }), mk({ id: 4, region: 'Desert' }), mk({ id: 5 })], baseCtx);
  assert.deepEqual(ranked.map((t) => t.id), [5]);
});

test('breakdown explains the score', () => {
  const r = scoreTask(mk({ tier: 'hard', hasOther: true }), baseCtx);
  assert.ok(r.breakdown.some((line) => line.includes('hard')));
  assert.ok(r.breakdown.some((line) => line.toLowerCase().includes('item')));
});

// The summary line must not state arithmetic that does not hold. Without the
// blessing factor it would read "Score 20.0 = value 10 / effort 1.00".
test('breakdown arithmetic holds under blessing hunt', () => {
  const ctx = { ...baseCtx, blessingHunt: true };
  const r = scoreTask(mk({ tier: 'easy', points: 10, blessing: true }), ctx);
  assert.equal(r.score, 20);
  const summary = r.breakdown[r.breakdown.length - 1];
  assert.match(summary, /Score 20\.0/);
  assert.match(summary, /blessing/i);
});

// At a mid-slider pointsVsCount, value is a fraction (points and countValue
// blended 50/50). Printing it with .toFixed(0) rounds it away, so the printed
// operands no longer multiply to the printed score - the whole point of this
// breakdown line is that a user can check the arithmetic themselves.
test('summary line operands multiply to the printed score at pointsVsCount 0.5', () => {
  const ctx = { ...baseCtx, pointsVsCount: 0.5 };
  const r = scoreTask(mk({ tier: 'easy', points: 11 }), ctx);
  const summary = r.breakdown[r.breakdown.length - 1];
  const match = summary.match(/Score (-?[\d.]+) = value (-?[\d.]+) \/ effort (-?[\d.]+)/);
  assert.ok(match, `summary line did not match expected shape: ${summary}`);
  const [, printedScore, printedValue, printedEffort] = match.map(Number);
  assert.ok(
    Math.abs(printedValue / printedEffort - printedScore) < 0.05,
    `operands ${printedValue} / ${printedEffort} do not multiply to ${printedScore}`);
});
