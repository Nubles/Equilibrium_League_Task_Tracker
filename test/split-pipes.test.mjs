import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitTopLevel } from '../src/split-pipes.mjs';

test('splits plain pipes', () => {
  assert.deepEqual(splitTopLevel('a|b|c'), ['a', 'b', 'c']);
});

test('ignores pipes inside wiki links', () => {
  assert.deepEqual(splitTopLevel('a|[[Spine (X)|spine]]|c'),
    ['a', '[[Spine (X)|spine]]', 'c']);
});

test('ignores pipes inside templates', () => {
  assert.deepEqual(splitTopLevel('s={{Skillreq|Agility|5}}|tier=easy'),
    ['s={{Skillreq|Agility|5}}', 'tier=easy']);
});

test('handles nested templates inside links', () => {
  assert.deepEqual(splitTopLevel('a|{{X|[[y|z]]}}|b'),
    ['a', '{{X|[[y|z]]}}', 'b']);
});

test('preserves empty fields', () => {
  assert.deepEqual(splitTopLevel('a||b'), ['a', '', 'b']);
});

test('returns single element when no pipes', () => {
  assert.deepEqual(splitTopLevel('abc'), ['abc']);
});

test('throws on an unexpected closing bracket', () => {
  assert.throws(() => splitTopLevel('a]]|b|c'), /Unbalanced/);
});

test('throws on an unclosed opening bracket', () => {
  assert.throws(() => splitTopLevel('{{a|b|c'), /Unbalanced/);
});

test('throws on mismatched bracket types', () => {
  assert.throws(() => splitTopLevel('[[foo}}|bar'), /Mismatched/);
});
