import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summariseProgress } from '../src/progress.mjs';

const mk = (id, points) => ({ id, points, tier: 'easy', region: 'Global' });

test('counts completed tasks and their points', () => {
  const s = summariseProgress([mk(1, 10), mk(2, 200), mk(3, 80)], new Set([1, 2]));
  assert.equal(s.taskCount, 2);
  assert.equal(s.points, 210);
});

test('ignores completed ids that are not real tasks', () => {
  const s = summariseProgress([mk(1, 10)], new Set([1, 999]));
  assert.equal(s.taskCount, 1);
});

test('first region milestone is 50', () => {
  const s = summariseProgress([], new Set());
  assert.equal(s.nextRegionMilestone, 50);
  assert.equal(s.tasksToNextRegion, 50);
});

test('at exactly 50 tasks the next milestone is 175', () => {
  const tasks = Array.from({ length: 50 }, (_, i) => mk(i + 1, 10));
  const s = summariseProgress(tasks, new Set(tasks.map((t) => t.id)));
  assert.equal(s.nextRegionMilestone, 175);
  assert.equal(s.tasksToNextRegion, 125);
});

test('past the last region milestone reports null', () => {
  const tasks = Array.from({ length: 451 }, (_, i) => mk(i + 1, 10));
  const s = summariseProgress(tasks, new Set(tasks.map((t) => t.id)));
  assert.equal(s.nextRegionMilestone, null);
  assert.equal(s.tasksToNextRegion, null);
});

test('first trophy threshold is 2000 points', () => {
  const s = summariseProgress([], new Set());
  assert.equal(s.nextTrophy, 2000);
  assert.equal(s.pointsToNextTrophy, 2000);
});

test('at exactly 2000 points the next trophy is 4000', () => {
  const s = summariseProgress([mk(1, 2000)], new Set([1]));
  assert.equal(s.nextTrophy, 4000);
  assert.equal(s.pointsToNextTrophy, 2000);
});

test('past the final trophy reports null', () => {
  const s = summariseProgress([mk(1, 48000)], new Set([1]));
  assert.equal(s.nextTrophy, null);
  assert.equal(s.pointsToNextTrophy, null);
});
