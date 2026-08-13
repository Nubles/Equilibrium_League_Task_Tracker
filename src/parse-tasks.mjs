import { splitTopLevel } from './split-pipes.mjs';
import { stripMarkup } from './strip-markup.mjs';

export const TIER_POINTS = {
  easy: 10, medium: 30, hard: 80, elite: 200, master: 400,
};

const ROW_RE = /^\{\{League2TaskRow\|(.*)\}\}\s*$/gm;
const SKILLREQ_RE = /\{\{Skillreq\|([A-Za-z ]+)\|(\d+)/g;

// Only these are named parameters. Matching against a fixed set rather than a
// generic `key=` pattern stops a description containing "=" being misread as
// a named parameter and silently dropped from the positional list.
const NAMED_PARAMS = new Set(['s', 'other', 'tier', 'region', 'blessingTask', 'id']);

function parseSkills(raw) {
  const out = [];
  for (const m of raw.matchAll(SKILLREQ_RE)) {
    out.push({ skill: m[1].trim(), level: Number(m[2]) });
  }
  return out;
}

/** Parse the raw wikitext of Equilibrium League/Tasks into task records. */
export function parseTasks(wikitext) {
  const tasks = [];

  for (const rowMatch of wikitext.matchAll(ROW_RE)) {
    const fields = splitTopLevel(rowMatch[1]);
    const positional = [];
    const named = {};

    for (const field of fields) {
      const eq = field.indexOf('=');
      const key = eq === -1 ? null : field.slice(0, eq).trim();
      if (key && NAMED_PARAMS.has(key)) {
        named[key] = field.slice(eq + 1);
      } else {
        positional.push(field);
      }
    }

    const tier = (named.tier || '').trim();
    if (!TIER_POINTS[tier]) continue;

    const otherText = stripMarkup(named.other || '');

    tasks.push({
      id: Number((named.id || '').trim()),
      name: stripMarkup(positional[0] || ''),
      description: stripMarkup(positional[1] || ''),
      tier,
      points: TIER_POINTS[tier],
      region: (named.region || '').trim(),
      blessing: (named.blessingTask || '').trim() === 'yes',
      skills: parseSkills(named.s || ''),
      otherText,
      hasOther: otherText.length > 0,
    });
  }

  return tasks;
}
