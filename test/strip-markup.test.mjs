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
  assert.equal(stripMarkup('A {{Coins|875}} reward'), 'A reward');
});

test('returns empty string for empty input', () => {
  assert.equal(stripMarkup(''), '');
});
