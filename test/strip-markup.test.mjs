import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripMarkup } from '../src/strip-markup.mjs';

test('unwraps piped wiki links to their label', () => {
  assert.equal(stripMarkup('Defeat a [[Spine (X)|spine]].'), 'Defeat a spine.');
});

test('unwraps plain wiki links', () => {
  assert.equal(stripMarkup('Travel to [[Anachronia]].'), 'Travel to Anachronia.');
});

test('renders Skillreq as skill and level', () => {
  assert.equal(stripMarkup('{{Skillreq|Slayer|25}}'), 'Slayer 25');
});

test('renders Skillreq with extra params', () => {
  assert.equal(stripMarkup('{{Skillreq|Total level|500|pic=Statistics.png}}'),
    'Total level 500');
});

test('removes italic markup', () => {
  assert.equal(stripMarkup("''See quest page''"), 'See quest page');
});

test('drops unknown templates', () => {
  assert.equal(stripMarkup('A {{UnknownTemplate|param}} reward'), 'A reward');
});

test('returns empty string for empty input', () => {
  assert.equal(stripMarkup(''), '');
});

test('renders QuestIcon as the quest name', () => {
  assert.equal(stripMarkup('Completion of {{QuestIcon|Let Them Eat Pie}}'),
    'Completion of Let Them Eat Pie');
});

test('renders Coins with the amount', () => {
  assert.equal(stripMarkup('{{Coins|1000}}'), '1000 coins');
});

test('renders the lowercase coins template too', () => {
  assert.equal(stripMarkup('pay {{coins|500}} to [[Matthias]]'),
    'pay 500 coins to Matthias');
});

test('renders LeagueRegion as the region name', () => {
  assert.equal(stripMarkup('{{LeagueRegion|Wilderness}}'), 'Wilderness');
});

test('renders fairycode as the code', () => {
  assert.equal(stripMarkup('{{fairycode|BJQ}}'), 'BJQ');
});
