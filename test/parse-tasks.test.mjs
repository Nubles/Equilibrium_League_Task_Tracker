import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTasks, TIER_POINTS } from '../src/parse-tasks.mjs';

const fixture = readFileSync(
  new URL('./fixtures/sample-rows.txt', import.meta.url), 'utf8');
const tasks = parseTasks(fixture);
const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));

test('parses every row', () => {
  assert.equal(tasks.length, 8);
});

test('assigns points from tier', () => {
  assert.equal(TIER_POINTS.master, 400);
  assert.equal(byId[9002].points, 400);
  assert.equal(byId[482].points, 10);
});

test('survives nested pipes in descriptions', () => {
  assert.equal(byId[484].description, 'Surge under the spine on Anachronia');
  assert.equal(byId[484].region, 'Anachronia');
  assert.equal(byId[484].tier, 'easy');
});

test('extracts a single skill requirement', () => {
  assert.deepEqual(byId[484].skills, [{ skill: 'Agility', level: 5 }]);
});

test('extracts multiple skill requirements', () => {
  assert.deepEqual(byId[9003].skills, [
    { skill: 'Herblore', level: 75 },
    { skill: 'Farming', level: 60 },
  ]);
});

test('treats prose requirements as no skill requirement', () => {
  assert.deepEqual(byId[486].skills, []);
});

test('captures pseudo-skills verbatim', () => {
  assert.deepEqual(byId[9001].skills, [{ skill: 'Total level', level: 500 }]);
  assert.deepEqual(byId[9002].skills, [{ skill: 'Combat', level: 152 }]);
});

test('flags blessing tasks', () => {
  assert.equal(byId[359].blessing, true);
  assert.equal(byId[482].blessing, false);
});

test('records other requirements as text plus a boolean', () => {
  assert.equal(byId[359].otherText, 'A mirror shield');
  assert.equal(byId[359].hasOther, true);
  assert.equal(byId[482].otherText, '');
  assert.equal(byId[482].hasOther, false);
});

test('ids are numbers', () => {
  assert.equal(typeof byId[482].id, 'number');
});

// Strictness. These rows are written inline rather than added to the shared
// fixture, because a malformed row in the fixture would break every test above.

test('throws on an unknown tier', () => {
  assert.throws(() => parseTasks(
    '{{League2TaskRow|N|D|s=|other=|tier=legendary|region=Global|id=1}}'), /tier/i);
});

test('throws on an unknown named parameter', () => {
  assert.throws(() => parseTasks(
    '{{League2TaskRow|N|D|s=|other=|tier=easy|region=Global|id=1|bogus=yes}}'), /bogus/);
});

test('throws when a positional field is missing', () => {
  assert.throws(() => parseTasks(
    '{{League2TaskRow|N|s=|other=|tier=easy|region=Global|id=1}}'), /positional/i);
});

test('accepts the clue parameter used by 42 real rows', () => {
  const [t] = parseTasks(
    '{{League2TaskRow|N|D|s=|other=|tier=easy|region=Global|id=102|clue=yes}}');
  assert.equal(t.id, 102);
  assert.equal(t.name, 'N');
  assert.equal(t.description, 'D');
});

test('accepts id 0, which the Leagues tutorial task really uses', () => {
  const [t] = parseTasks(
    '{{League2TaskRow|N|D|s=|other=|tier=easy|region=Misthalin|id=0}}');
  assert.equal(t.id, 0);
});
