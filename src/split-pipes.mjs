const CLOSER_FOR = { '[[': ']]', '{{': '}}' };
const CLOSERS = new Set([']]', '}}']);

/**
 * Split a wikitext parameter string on `|`, ignoring pipes nested inside
 * [[wiki links]] or {{templates}}.
 *
 * Throws on malformed input. This is the foundation every later parser sits
 * on, and silently merging fields would corrupt task records with no signal,
 * so unbalanced or mismatched brackets fail loudly instead.
 */
export function splitTopLevel(s) {
  const parts = [];
  const expected = [];
  let cur = '';

  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);

    if (CLOSER_FOR[two]) {
      expected.push(CLOSER_FOR[two]);
      cur += two;
      i++;
      continue;
    }

    if (CLOSERS.has(two)) {
      if (expected.length === 0) {
        throw new Error(
          `Unbalanced wikitext: unexpected "${two}" at index ${i} in: ${s.slice(0, 80)}`);
      }
      const want = expected.pop();
      if (want !== two) {
        throw new Error(
          `Mismatched wikitext: expected "${want}" but found "${two}" at index ${i} in: ${s.slice(0, 80)}`);
      }
      cur += two;
      i++;
      continue;
    }

    if (s[i] === '|' && expected.length === 0) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += s[i];
  }

  if (expected.length > 0) {
    throw new Error(
      `Unbalanced wikitext: ${expected.length} unclosed bracket(s) in: ${s.slice(0, 80)}`);
  }

  parts.push(cur);
  return parts;
}
