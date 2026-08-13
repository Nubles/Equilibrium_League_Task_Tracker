/**
 * Split a wikitext parameter string on `|`, ignoring pipes nested inside
 * [[wiki links]] or {{templates}}.
 */
export function splitTopLevel(s) {
  const parts = [];
  let depth = 0;
  let cur = '';

  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === '[[' || two === '{{') {
      depth++;
      cur += two;
      i++;
      continue;
    }
    if (two === ']]' || two === '}}') {
      depth--;
      cur += two;
      i++;
      continue;
    }
    if (s[i] === '|' && depth === 0) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += s[i];
  }
  parts.push(cur);
  return parts;
}
