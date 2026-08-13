import { splitTopLevel } from './split-pipes.mjs';
import { stripMarkup } from './strip-markup.mjs';

export const TIER_POINTS = {
  easy: 10, medium: 30, hard: 80, elite: 200, master: 400,
};

const ROW_RE = /^\{\{League2TaskRow\|(.*)\}\}\s*$/gm;
const SKILLREQ_RE = /\{\{Skillreq\|([A-Za-z ]+)\|(\d+)/g;

// Every top-level parameter the row template uses. Matching against a fixed set
// rather than a generic `key=` pattern stops a description containing "=" being
// misread as a named parameter and silently dropped from the positional list.
//
// `clue` appears on 42 clue-scroll rows. `pic` is deliberately absent: it only
// ever occurs nested inside {{Skillreq|Total level|500|pic=Statistics.png}}, so
// splitTopLevel keeps it inside the `s` field and it is never a top-level param.
const NAMED_PARAMS = new Set(['s', 'other', 'tier', 'region', 'blessingTask', 'id', 'clue']);

function parseSkills(raw) {
  const out = [];
  for (const m of raw.matchAll(SKILLREQ_RE)) {
    out.push({ skill: m[1].trim(), level: Number(m[2]) });
  }
  return out;
}

/**
 * Parse the raw wikitext of Equilibrium League/Tasks into task records.
 *
 * Structurally unexpected rows throw rather than being skipped or defaulted.
 * The only caller is the build script, so a change to the wiki's row format
 * surfaces loudly at build time instead of silently shipping a corrupted
 * tasks.json. Every error names the offending row id.
 */
export function parseTasks(wikitext) {
  const tasks = [];

  for (const rowMatch of wikitext.matchAll(ROW_RE)) {
    const raw = rowMatch[1];
    const where = (raw.match(/\|id=(\d+)/) || [, '?'])[1];
    const fields = splitTopLevel(raw);
    const positional = [];
    const named = {};

    for (const field of fields) {
      const eq = field.indexOf('=');
      const key = eq === -1 ? null : field.slice(0, eq).trim();
      if (key && NAMED_PARAMS.has(key)) {
        named[key] = field.slice(eq + 1);
      } else if (key && /^[A-Za-z][A-Za-z0-9]*$/.test(key)) {
        throw new Error(`Unknown parameter "${key}" in task row id=${where}`);
      } else {
        positional.push(field);
      }
    }

    if (positional.length !== 2) {
      throw new Error(
        `Expected 2 positional fields, found ${positional.length}, in task row id=${where}`);
    }

    const tier = (named.tier || '').trim();
    if (!TIER_POINTS[tier]) {
      throw new Error(`Unknown tier "${tier}" in task row id=${where}`);
    }

    // Guarded so a missing id cannot silently become 0, which is a real id:
    // the Leagues tutorial task is genuinely id=0.
    if (!/^\d+$/.test((named.id || '').trim())) {
      throw new Error(`Missing or non-numeric id in task row: ${raw.slice(0, 80)}`);
    }

    const otherText = stripMarkup(named.other || '');

    tasks.push({
      id: Number((named.id || '').trim()),
      name: stripMarkup(positional[0]),
      description: stripMarkup(positional[1]),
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
