# Equilibrium League Task Advisor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a static web app that tells three named players which Equilibrium League task to do next, ranked by value, filtered to what they can actually complete right now.

**Architecture:** A build-time Node script parses the RuneScape wiki's task page into a committed `data/tasks.json`, so the app makes zero wiki requests at runtime. A ~50-line Cloudflare Worker proxies WikiSync (mandatory — that host sends no CORS headers on any path, including OPTIONS preflight). A dependency-free static frontend on GitHub Pages loads the JSON, fetches player state through the proxy, and ranks client-side. Ranking logic lives in plain ES modules imported unchanged by both the browser and the Node test runner, so there is no build step and no bundler.

**Tech Stack:** Node 20+ (built-in `node:test`, built-in `fetch`), vanilla ES modules, zero runtime dependencies, Cloudflare Workers (`npx wrangler`), GitHub Pages.

## Global Constraints

- **Node >= 20** — required for the built-in test runner and global `fetch`.
- **The test script is exactly `node --test`** (bare, no path argument). On Node
  25 / Windows, `node --test test/` fails with `Cannot find module ...\test` —
  the directory is treated as the entry script. Bare `node --test` uses built-in
  auto-discovery and needs no glob, so it behaves identically in PowerShell and
  bash. Always verify work with `npm test`, never by running a single test file.
- **Zero runtime dependencies.** No npm packages in `src/`, `tools/`, or `worker/`. `npx wrangler` is used for deployment only and is never imported.
- **ES modules everywhere.** `.mjs` extension, `"type": "module"` in `package.json`. Every module in `src/` must import cleanly in both Node and a browser.
- **Tests must never hit the network.** All parser tests run against committed fixtures. Any test that would require a live HTTP call is instead a manual verification step.
- **Point values are exact:** easy 10, medium 30, hard 80, elite 200, master 400.
- **Region unlock milestones (task _count_):** 50, 175, 300, 450.
- **Trophy thresholds (league _points_):** 2,000 / 4,000 / 10,000 / 17,000 / 25,000 / 35,000 / 48,000.
- **Relic thresholds (league _points_):** 10 / 750 / 1,750 / 3,500 / 6,000 / 12,000 / 20,000.
- **Canonical region names**, exactly as they appear in the wikitext: `Global`, `Misthalin`, `Havenhythe`, `Karamja`, `Asgarnia`, `Kandarin`, `Fremennik`, `Wilderness`, `Desert`, `Morytania`, `Tirannwn`, `Anachronia`.
- **WikiSync endpoint:** `https://sync.runescape.wiki/runescape/player/{rsn}/LEAGUE_2`
- **Outbound User-Agent** on every server-side request to a RuneScape host must be descriptive and carry contact details. Never send an anonymous or spoofed UA.
- **The dataset must parse to exactly 1,152 tasks.** Any parser change that alters this count is a regression.

## Two deliberate refinements to the approved spec

Both simplify without losing capability. Flagged here so they are not mistaken for drift.

1. **`items: []` becomes `otherText` + `hasOther`.** The spec proposed parsing `other=` into a structured item array. Real values like `875 [[coins]]`, `Materials to make a [[ring of duelling]]`, and `See [[Pineapple Punch]] for ingredients` do not decompose into clean item lists without losing quantities and intent. Ranking only needs "does this require gathering something" (a boolean); the UI only needs readable text. Structured items are YAGNI.
2. **The "region push" and "trophy push" toggles become one slider.** They are opposite ends of a single axis — count-optimisation versus points-optimisation — so a `pointsVsCount` slider from 0.0 (pure points) to 1.0 (pure count) subsumes both and is strictly more expressive. The blessing multiplier stays a separate toggle because it is genuinely orthogonal.

## File Structure

| Path | Responsibility |
|---|---|
| `package.json` | Module type, Node engine floor, `test` and `build:tasks` scripts |
| `.gitignore` | `node_modules/`, `.claude/`, `.wrangler/` |
| `src/split-pipes.mjs` | Depth-aware `\|` splitter — the one genuinely tricky parsing primitive |
| `src/strip-markup.mjs` | Wiki markup → readable plain text |
| `src/parse-tasks.mjs` | Wikitext → task records (uses the two modules above) |
| `src/levels.mjs` | Player level lookup incl. `Total level` / `Combat` pseudo-skills |
| `src/ranking.mjs` | Hard filters, effort model, scoring, sorting |
| `src/almost-there.mjs` | Near-miss analysis grouped by skill |
| `src/wikisync.mjs` | Proxy client + `localStorage` cache and fallback |
| `src/config.mjs` | Proxy URL, default weights |
| `src/app.mjs` | DOM wiring only — no logic worth testing |
| `tools/build-tasks.mjs` | Fetch wiki, run parser, write `data/tasks.json` |
| `data/tasks.json` | Committed build output, the app's only data source |
| `worker/src/index.mjs` | CORS proxy with 5-minute edge cache |
| `worker/wrangler.toml` | Worker config |
| `test/fixtures/sample-rows.txt` | ~15 hand-picked rows covering every edge case |
| `test/*.test.mjs` | Unit tests per module |
| `index.html`, `styles.css` | Page shell |

---

### Task 1: Scaffold and the depth-aware pipe splitter

Wiki rows nest pipes inside `[[a|b]]` and `{{Skillreq|X|Y}}`, so `split('|')` corrupts them. This primitive is the foundation of all parsing.

**Files:**
- Create: `package.json`, `.gitignore`, `src/split-pipes.mjs`
- Test: `test/split-pipes.test.mjs`

**Interfaces:**
- Consumes: nothing
- Produces: `splitTopLevel(s: string) => string[]` — splits on `|` only at bracket depth zero

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "equilibrium-league-task-tracker",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20" },
  "scripts": {
    "test": "node --test",
    "build:tasks": "node tools/build-tasks.mjs"
  }
}
```

- [ ] **Step 2: Create `.gitignore`**

```
node_modules/
.claude/
.wrangler/
.superpowers/
```

- [ ] **Step 3: Write the failing test**

Create `test/split-pipes.test.mjs`:

```js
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
```

Malformed input must fail loudly rather than silently merging fields. A counter
that only tracks depth cannot detect `[[foo}}`, so the implementation tracks the
expected closer on a stack.

- [ ] **Step 4: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/split-pipes.mjs'`

- [ ] **Step 5: Write the implementation**

Create `src/split-pipes.mjs`:

```js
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
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 9 tests

- [ ] **Step 7: Commit**

```bash
git add package.json .gitignore src/split-pipes.mjs test/split-pipes.test.mjs
git commit -m "feat: add depth-aware wikitext pipe splitter"
```

---

### Task 2: Wiki markup stripper

Descriptions and requirement text carry wiki markup that must render as readable prose in the UI.

**Files:**
- Create: `src/strip-markup.mjs`
- Test: `test/strip-markup.test.mjs`

**Interfaces:**
- Consumes: nothing
- Produces: `stripMarkup(s: string) => string`

- [ ] **Step 1: Write the failing test**

Create `test/strip-markup.test.mjs`:

```js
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
```

These five templates are the only non-`Skillreq` templates that appear inside
task rows. Verified against the live wiki data: without these handlers, 34 of
the 1,152 rows lose content — 32 `other=` fields are damaged and 4 strip to
completely empty, which would wrongly set `hasOther` to false and silently
disable the item effort penalty in Task 6's ranking.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/strip-markup.mjs'`

- [ ] **Step 3: Write the implementation**

Create `src/strip-markup.mjs`:

```js
/**
 * Convert wikitext fragments into readable plain text.
 *
 * Named templates are resolved BEFORE the generic template strip at the end.
 * Order matters: the catch-all deletes a template wholesale, so anything
 * carrying content a reader needs must be handled above it. Only five
 * templates ever appear inside task rows — Skillreq, QuestIcon, Coins,
 * LeagueRegion and fairycode — and all five are handled here.
 */
export function stripMarkup(s) {
  if (!s) return '';
  return s
    // {{Skillreq|Slayer|25|pic=...}} -> "Slayer 25"
    .replace(/\{\{Skillreq\|([A-Za-z ]+)\|(\d+)[^}]*\}\}/g, '$1 $2')
    // {{QuestIcon|Wiz Kid}} -> "Wiz Kid"
    .replace(/\{\{QuestIcon\|([^|}]*)[^}]*\}\}/gi, '$1')
    // {{Coins|1000}} -> "1000 coins". The wiki uses both {{Coins}} and {{coins}}.
    .replace(/\{\{Coins\|([^|}]*)[^}]*\}\}/gi, '$1 coins')
    // {{LeagueRegion|Wilderness}} -> "Wilderness"
    .replace(/\{\{LeagueRegion\|([^|}]*)[^}]*\}\}/gi, '$1')
    // {{fairycode|BJQ}} -> "BJQ"
    .replace(/\{\{fairycode\|([^|}]*)[^}]*\}\}/gi, '$1')
    // [[target|label]] -> "label"
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    // [[target]] -> "target"
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    // ''italic'' / '''bold'''
    .replace(/'{2,3}/g, '')
    // any remaining template
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 21 tests total

- [ ] **Step 5: Commit**

```bash
git add src/strip-markup.mjs test/strip-markup.test.mjs
git commit -m "feat: add wiki markup stripper"
```

---

### Task 3: Task row parser

**Files:**
- Create: `src/parse-tasks.mjs`, `test/fixtures/sample-rows.txt`
- Test: `test/parse-tasks.test.mjs`

**Interfaces:**
- Consumes: `splitTopLevel` from `src/split-pipes.mjs`, `stripMarkup` from `src/strip-markup.mjs`
- Produces:
  - `TIER_POINTS: { easy: 10, medium: 30, hard: 80, elite: 200, master: 400 }`
  - `parseTasks(wikitext: string) => Task[]`
  - `Task = { id: number, name: string, description: string, tier: string, points: number, region: string, blessing: boolean, skills: {skill: string, level: number}[], otherText: string, hasOther: boolean }`

- [ ] **Step 1: Create the fixture**

Create `test/fixtures/sample-rows.txt` with these exact lines (real rows copied from the wiki, chosen to cover nested pipes, blessings, pseudo-skills, quest gating, multi-skill requirements, and empty fields):

```
{{League2TaskRow|Complete the base camp tutorial on Anachronia.|Complete the [[Anachronia base camp|base camp]] tutorial.|s=|other=|tier=easy|region=Anachronia|id=482}}
{{League2TaskRow|Surge under the spine on Anachronia.|[[Surge]] under the [[Spine (Anachronia Agility Course)|spine]] on Anachronia|s={{Skillreq|Agility|5}}|other=|tier=easy|region=Anachronia|id=484}}
{{League2TaskRow|Complete the quest: Raksha, the Shadow Colossus.|Complete [[Raksha, the Shadow Colossus (quest)|Raksha, the Shadow Colossus]] quest.|s=''See quest page''|other=|tier=easy|region=Anachronia|id=486}}
{{League2TaskRow|Defeat a cockatrice in the Fremennik Province.|Defeat a [[cockatrice]] in the [[Fremennik Province]].|s={{Skillreq|Slayer|25}}|other=A [[mirror shield]]|tier=easy|region=Fremennik|blessingTask=yes|id=359}}
{{League2TaskRow|Reach a total level of 500.|Reach a [[total level]] of 500.|s={{Skillreq|Total level|500|pic=Statistics.png}}|other=|tier=medium|region=Global|id=9001}}
{{League2TaskRow|Reach combat level 152.|Reach [[combat level]] 152.|s={{Skillreq|Combat|152}}|other=|tier=master|region=Global|id=9002}}
{{League2TaskRow|Craft a fake task with two skills.|Do [[a thing]] requiring two skills.|s={{Skillreq|Herblore|75}}{{Skillreq|Farming|60}}|other=875 [[coins]]|tier=hard|region=Misthalin|id=9003}}
{{League2TaskRow|An elite task with items.|Bring [[Logs]] of any kind.|s={{Skillreq|Firemaking|90}}|other=[[Logs]] of any kind|tier=elite|region=Desert|id=9004}}
```

- [ ] **Step 2: Write the failing test**

Create `test/parse-tasks.test.mjs`:

```js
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
```

Verified against the live page: all 1,152 rows yield exactly 2 positional fields
and use only the seven parameters in `NAMED_PARAMS`, so none of these throws can
fire on today's data.

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/parse-tasks.mjs'`

- [ ] **Step 4: Write the implementation**

Create `src/parse-tasks.mjs`:

```js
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
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 36 tests total

- [ ] **Step 6: Commit**

```bash
git add src/parse-tasks.mjs test/parse-tasks.test.mjs test/fixtures/sample-rows.txt
git commit -m "feat: parse League2TaskRow wikitext into task records"
```

---

### Task 4: Build script and dataset integrity test

**Files:**
- Create: `tools/build-tasks.mjs`, `data/tasks.json` (generated, committed)
- Test: `test/tasks-data.test.mjs`

**Interfaces:**
- Consumes: `parseTasks` from `src/parse-tasks.mjs`
- Produces: `data/tasks.json` — `{ generatedAt: string, source: string, tasks: Task[] }`

- [ ] **Step 1: Write the build script**

Create `tools/build-tasks.mjs`:

```js
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { parseTasks } from '../src/parse-tasks.mjs';

const SOURCE = 'https://runescape.wiki/w/Equilibrium_League/Tasks?action=raw';
const UA = 'EquilibriumLeagueTaskTracker/1.0 (personal tool, 3 users; +https://github.com/Nubles/Equilibrium_League_Task_Tracker)';
const EXPECTED_TASKS = 1152;
const OUT = new URL('../data/tasks.json', import.meta.url);

const res = await fetch(SOURCE, { headers: { 'User-Agent': UA } });
if (!res.ok) {
  console.error(`Fetch failed: HTTP ${res.status}`);
  process.exit(1);
}

const tasks = parseTasks(await res.text());

if (tasks.length !== EXPECTED_TASKS) {
  console.error(`Parsed ${tasks.length} tasks, expected ${EXPECTED_TASKS}.`);
  console.error('The wiki page format may have changed. Refusing to write.');
  process.exit(1);
}

// Rewrite only when the task data itself changed. `generatedAt` alone would
// otherwise make every run produce a diff, so the weekly refresh workflow would
// commit a no-op change each week and bury real changes in the noise.
if (existsSync(OUT)) {
  const current = JSON.parse(readFileSync(OUT, 'utf8'));
  if (JSON.stringify(current.tasks) === JSON.stringify(tasks)) {
    console.log(`No change: ${tasks.length} tasks already up to date.`);
    process.exit(0);
  }
}

mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
writeFileSync(
  OUT,
  JSON.stringify({ generatedAt: new Date().toISOString(), source: SOURCE, tasks }, null, 2),
);

console.log(`Wrote ${tasks.length} tasks to data/tasks.json`);
```

- [ ] **Step 2: Run the build**

Run: `npm run build:tasks`
Expected: `Wrote 1152 tasks to data/tasks.json`

If it reports a different count, stop and inspect the wiki page format before continuing — do not adjust `EXPECTED_TASKS` to make it pass.

Then run it a **second** time and confirm it reports:

```
No change: 1152 tasks already up to date.
```

and leaves `data/tasks.json` byte-identical (`git status --porcelain data/tasks.json` prints
nothing). This idempotency is what makes the weekly refresh workflow in Task 11 meaningful — the
workflow commits only when `git status` shows a change, so a build that always rewrote the
timestamp would commit a no-op every week.

- [ ] **Step 3: Write the dataset integrity test**

Create `test/tasks-data.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { tasks } = JSON.parse(
  readFileSync(new URL('../data/tasks.json', import.meta.url), 'utf8'));

test('has exactly 1152 tasks', () => {
  assert.equal(tasks.length, 1152);
});

test('tier distribution matches the wiki', () => {
  const counts = {};
  for (const t of tasks) counts[t.tier] = (counts[t.tier] || 0) + 1;
  assert.deepEqual(counts,
    { easy: 243, medium: 289, hard: 276, elite: 307, master: 37 });
});

test('total points on the board is 109380', () => {
  assert.equal(tasks.reduce((a, t) => a + t.points, 0), 109380);
});

// Note `>= 0`, not `> 0`: the Leagues tutorial task genuinely has id=0.
test('every task has a unique numeric id', () => {
  const ids = new Set(tasks.map((t) => t.id));
  assert.equal(ids.size, 1152);
  assert.ok(tasks.every((t) => Number.isInteger(t.id) && t.id >= 0));
});

test('every task has a known region', () => {
  const known = new Set(['Global', 'Misthalin', 'Havenhythe', 'Karamja',
    'Asgarnia', 'Kandarin', 'Fremennik', 'Wilderness', 'Desert',
    'Morytania', 'Tirannwn', 'Anachronia']);
  const bad = tasks.filter((t) => !known.has(t.region));
  assert.deepEqual(bad.map((t) => t.region), []);
});

test('55 blessing tasks', () => {
  assert.equal(tasks.filter((t) => t.blessing).length, 55);
});

// 621, not 624. Three rows (ids 280, 490, 634) leave `s=` empty and mention a
// Skillreq inside `other=`, but each is conditional — "Dusty key OR Agility 70",
// "Herblore 70 IF cleaning the herb yourself". Those are not hard requirements,
// and filtering on them would wrongly hide tasks the player can do the other way.
test('621 tasks carry mandatory skill requirements', () => {
  assert.equal(tasks.filter((t) => t.skills.length > 0).length, 621);
});

test('no task has an empty name', () => {
  assert.ok(tasks.every((t) => t.name.length > 0));
});
```

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: PASS — 44 tests total

- [ ] **Step 5: Commit**

```bash
git add tools/build-tasks.mjs data/tasks.json test/tasks-data.test.mjs
git commit -m "feat: add wiki build script and dataset integrity tests"
```

---

### Task 5: Player levels and pseudo-skills

`Total level` and `Combat` appear in requirements but are not real skills. WikiSync sends only a `levels` map, so `Combat` may be absent — in which case its one task must be treated as unverifiable rather than silently assumed met.

**Files:**
- Create: `src/levels.mjs`
- Test: `test/levels.test.mjs`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `effectiveLevel(skill: string, levels: Record<string, number>) => number | null` — `null` means "cannot determine"
  - `meetsRequirements(task: Task, levels) => boolean`
  - `unmetRequirements(task: Task, levels) => {skill: string, level: number, have: number|null}[]` — `have` is `null` when the level cannot be determined

- [ ] **Step 1: Write the failing test**

Create `test/levels.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveLevel, meetsRequirements, unmetRequirements } from '../src/levels.mjs';

const levels = { Attack: 70, Slayer: 60, Herblore: 80 };

test('reads a real skill', () => {
  assert.equal(effectiveLevel('Attack', levels), 70);
});

test('missing skill counts as level 1', () => {
  assert.equal(effectiveLevel('Runecrafting', levels), 1);
});

test('Total level sums real skills', () => {
  assert.equal(effectiveLevel('Total level', levels), 210);
});

test('Combat is null when absent', () => {
  assert.equal(effectiveLevel('Combat', levels), null);
});

test('Combat is read when present', () => {
  assert.equal(effectiveLevel('Combat', { ...levels, Combat: 100 }), 100);
});

test('Total level excludes Combat pseudo-skill', () => {
  assert.equal(effectiveLevel('Total level', { ...levels, Combat: 100 }), 210);
});

test('task with no requirements is always met', () => {
  assert.equal(meetsRequirements({ skills: [] }, levels), true);
});

test('met when level is equal', () => {
  assert.equal(meetsRequirements({ skills: [{ skill: 'Slayer', level: 60 }] }, levels), true);
});

test('unmet when level is below', () => {
  assert.equal(meetsRequirements({ skills: [{ skill: 'Slayer', level: 61 }] }, levels), false);
});

test('all requirements must be met', () => {
  const task = { skills: [{ skill: 'Attack', level: 70 }, { skill: 'Slayer', level: 99 }] };
  assert.equal(meetsRequirements(task, levels), false);
});

test('undeterminable requirement is never met', () => {
  assert.equal(meetsRequirements({ skills: [{ skill: 'Combat', level: 152 }] }, levels), false);
});

test('unmetRequirements reports the gap', () => {
  const task = { skills: [{ skill: 'Slayer', level: 65 }, { skill: 'Attack', level: 70 }] };
  assert.deepEqual(unmetRequirements(task, levels),
    [{ skill: 'Slayer', level: 65, have: 60 }]);
});

test('undeterminable requirement reports have as null, not 0', () => {
  const task = { skills: [{ skill: 'Combat', level: 152 }] };
  assert.deepEqual(unmetRequirements(task, levels),
    [{ skill: 'Combat', level: 152, have: null }]);
});

test('Total level ignores non-numeric entries', () => {
  assert.equal(effectiveLevel('Total level', { ...levels, note: 'ignore me' }), 210);
});
```

`have: null` rather than `0` is deliberate. Combat level 0 does not exist in
RuneScape, so a caller rendering "you have 0, need 152" would state a falsehood
instead of admitting the value is unknown. Task 7 relies on this to skip
requirements it cannot plan around.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/levels.mjs'`

- [ ] **Step 3: Write the implementation**

Create `src/levels.mjs`:

```js
const PSEUDO = new Set(['Total level', 'Combat']);

/**
 * Resolve a requirement's skill name against a player's level map.
 * Returns null when the value cannot be determined from WikiSync data.
 */
export function effectiveLevel(skill, levels) {
  if (skill === 'Total level') {
    // Numeric guard matches the single-skill branch below. Without it a stray
    // non-numeric entry would turn `sum + lvl` into string concatenation and
    // silently corrupt every Total-level comparison.
    return Object.entries(levels)
      .filter(([name, lvl]) => !PSEUDO.has(name) && typeof lvl === 'number')
      .reduce((sum, [, lvl]) => sum + lvl, 0);
  }
  if (skill === 'Combat') {
    return typeof levels.Combat === 'number' ? levels.Combat : null;
  }
  return typeof levels[skill] === 'number' ? levels[skill] : 1;
}

/**
 * Requirements the player does not currently satisfy.
 *
 * `have` stays `null` when the level cannot be determined. Reporting 0 would be
 * a lie — Combat level 0 does not exist in RuneScape — and any caller that
 * displayed it would state something false rather than "unknown".
 */
export function unmetRequirements(task, levels) {
  const out = [];
  for (const req of task.skills) {
    const have = effectiveLevel(req.skill, levels);
    if (have === null || have < req.level) {
      out.push({ skill: req.skill, level: req.level, have });
    }
  }
  return out;
}

export function meetsRequirements(task, levels) {
  return unmetRequirements(task, levels).length === 0;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 58 tests total

- [ ] **Step 5: Commit**

```bash
git add src/levels.mjs test/levels.test.mjs
git commit -m "feat: resolve player levels including Total level and Combat"
```

---

### Task 6: Ranking — filters, effort model, and scoring

**Files:**
- Create: `src/config.mjs`, `src/ranking.mjs`
- Test: `test/ranking.test.mjs`

**Interfaces:**
- Consumes: `meetsRequirements`, `effectiveLevel` from `src/levels.mjs`
- Produces:
  - `DEFAULT_WEIGHTS` from `src/config.mjs`
  - `isCandidate(task, ctx) => boolean`
  - `taskEffort(task, ctx) => number`
  - `scoreTask(task, ctx) => { score: number, effort: number, value: number, breakdown: string[] }`
  - `rankTasks(tasks, ctx) => (Task & {score, effort, value, breakdown})[]` sorted by score descending
  - `ctx = { levels, completedIds: Set<number>, regions: string[], weights, pointsVsCount: number, blessingHunt: boolean }`

- [ ] **Step 1: Create the config module**

Create `src/config.mjs`:

```js
// Replace after Task 9 with the deployed Worker URL.
export const PROXY_BASE = 'https://eq-league-proxy.workers.dev';

export const DEFAULT_WEIGHTS = {
  // Relative time cost of a tier, versus an easy task.
  base: { easy: 1, medium: 2.5, hard: 6, elite: 15, master: 40 },
  // Multiplier when a task needs items gathered or bought.
  itemPenalty: 1.35,
  // Lowest the stretch factor can drive effort (at 2x the required level).
  stretchFloor: 0.6,
  // Multiplier applied to blessing tasks when blessing hunt is on.
  blessingBoost: 2.0,
  // Flat value every task contributes at pointsVsCount = 1.
  countValue: 40,
};

export const REGION_MILESTONES = [50, 175, 300, 450];
export const TROPHY_THRESHOLDS = [2000, 4000, 10000, 17000, 25000, 35000, 48000];
export const RELIC_THRESHOLDS = [10, 750, 1750, 3500, 6000, 12000, 20000];
```

- [ ] **Step 2: Write the failing test**

Create `test/ranking.test.mjs`:

```js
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
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/ranking.mjs'`

- [ ] **Step 4: Write the implementation**

Create `src/ranking.mjs`:

```js
import { meetsRequirements, effectiveLevel } from './levels.mjs';

/** A task the player could start right now. */
export function isCandidate(task, ctx) {
  if (ctx.completedIds.has(task.id)) return false;
  if (!ctx.regions.includes(task.region)) return false;
  return meetsRequirements(task, ctx.levels);
}

/**
 * How much the binding requirement is overshot.
 * 1.0 when exactly at the requirement, falling to stretchFloor at 2x or more.
 */
function requirementStretch(task, ctx) {
  if (task.skills.length === 0) return 1;
  let tightest = Infinity;
  for (const req of task.skills) {
    const have = effectiveLevel(req.skill, ctx.levels);
    if (have === null) continue;
    tightest = Math.min(tightest, have / req.level);
  }
  if (!Number.isFinite(tightest)) return 1;
  const over = Math.min(Math.max(tightest - 1, 0), 1);
  return 1 - over * (1 - ctx.weights.stretchFloor);
}

export function taskEffort(task, ctx) {
  const w = ctx.weights;
  return w.base[task.tier]
    * requirementStretch(task, ctx)
    * (task.hasOther ? w.itemPenalty : 1);
}

/**
 * Blend point value against flat count value.
 * pointsVsCount 0 = pure points (trophy push), 1 = pure count (region push).
 */
function taskValue(task, ctx) {
  const r = ctx.pointsVsCount;
  return task.points * (1 - r) + ctx.weights.countValue * r;
}

export function scoreTask(task, ctx) {
  const effort = taskEffort(task, ctx);
  const value = taskValue(task, ctx);
  const blessing = ctx.blessingHunt && task.blessing ? ctx.weights.blessingBoost : 1;
  const score = (value / effort) * blessing;

  const breakdown = [
    `${task.points} points, ${task.tier} tier (base effort ${ctx.weights.base[task.tier]})`,
  ];
  const stretch = requirementStretch(task, ctx);
  if (stretch < 1) {
    breakdown.push(`Comfortably above the level requirement (effort x${stretch.toFixed(2)})`);
  }
  if (task.hasOther) {
    breakdown.push(`Needs items first (effort x${ctx.weights.itemPenalty})`);
  }
  if (ctx.pointsVsCount > 0) {
    breakdown.push(`Count-weighted at ${Math.round(ctx.pointsVsCount * 100)}% (value ${value.toFixed(0)})`);
  }
  if (blessing > 1) {
    breakdown.push(`Blessing task (score x${blessing})`);
  }
  // The blessing multiplier must appear in this equation. Omitting it makes the
  // line state something false — the whole point of `breakdown` is that a user
  // can check the arithmetic, so it has to actually add up.
  breakdown.push(
    blessing > 1
      ? `Score ${score.toFixed(1)} = value ${value.toFixed(0)} / effort ${effort.toFixed(2)} x ${blessing} blessing`
      : `Score ${score.toFixed(1)} = value ${value.toFixed(0)} / effort ${effort.toFixed(2)}`);

  return { score, effort, value, breakdown };
}

export function rankTasks(tasks, ctx) {
  return tasks
    .filter((t) => isCandidate(t, ctx))
    .map((t) => ({ ...t, ...scoreTask(t, ctx) }))
    .sort((a, b) => b.score - a.score);
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 74 tests total

- [ ] **Step 6: Commit**

```bash
git add src/config.mjs src/ranking.mjs test/ranking.test.mjs
git commit -m "feat: add task filtering, effort model and scoring"
```

---

### Task 7: "Almost there" near-miss analysis

**Files:**
- Create: `src/almost-there.mjs`
- Test: `test/almost-there.test.mjs`

**Interfaces:**
- Consumes: `unmetRequirements` from `src/levels.mjs`
- Produces: `almostThere(tasks, ctx, maxGap = 3) => { skill, have, need, gap, taskCount, totalPoints, tasks }[]` sorted by `totalPoints` descending

- [ ] **Step 1: Write the failing test**

Create `test/almost-there.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { almostThere } from '../src/almost-there.mjs';
import { DEFAULT_WEIGHTS } from '../src/config.mjs';

const ctx = {
  levels: { Slayer: 71, Mining: 50 },
  completedIds: new Set([99]),
  regions: ['Global'],
  weights: DEFAULT_WEIGHTS,
  pointsVsCount: 0,
  blessingHunt: false,
};

const mk = (over = {}) => ({
  id: 1, name: 'x', tier: 'hard', points: 80, region: 'Global',
  blessing: false, skills: [], hasOther: false, ...over,
});

test('groups tasks blocked by one skill within the gap', () => {
  const out = almostThere([
    mk({ id: 2, skills: [{ skill: 'Slayer', level: 73 }] }),
    mk({ id: 3, skills: [{ skill: 'Slayer', level: 72 }] }),
  ], ctx);
  assert.equal(out.length, 1);
  assert.equal(out[0].skill, 'Slayer');
  assert.equal(out[0].have, 71);
  assert.equal(out[0].need, 73);
  assert.equal(out[0].gap, 2);
  assert.equal(out[0].taskCount, 2);
  assert.equal(out[0].totalPoints, 160);
});

test('excludes tasks beyond the gap', () => {
  const out = almostThere([mk({ id: 2, skills: [{ skill: 'Slayer', level: 99 }] })], ctx);
  assert.deepEqual(out, []);
});

test('excludes tasks blocked by more than one skill', () => {
  const out = almostThere([mk({
    id: 2, skills: [{ skill: 'Slayer', level: 72 }, { skill: 'Mining', level: 52 }],
  })], ctx);
  assert.deepEqual(out, []);
});

test('counts a task blocked by one skill even when another is already met', () => {
  const out = almostThere([mk({
    id: 2, skills: [{ skill: 'Slayer', level: 72 }, { skill: 'Mining', level: 50 }],
  })], ctx);
  assert.equal(out.length, 1);
  assert.equal(out[0].skill, 'Slayer');
});

test('excludes completed tasks', () => {
  const out = almostThere([mk({ id: 99, skills: [{ skill: 'Slayer', level: 72 }] })], ctx);
  assert.deepEqual(out, []);
});

test('excludes locked regions', () => {
  const out = almostThere([mk({
    id: 2, region: 'Desert', skills: [{ skill: 'Slayer', level: 72 }],
  })], ctx);
  assert.deepEqual(out, []);
});

test('sorts groups by total points descending', () => {
  const out = almostThere([
    mk({ id: 2, points: 10, tier: 'easy', skills: [{ skill: 'Slayer', level: 72 }] }),
    mk({ id: 3, points: 200, tier: 'elite', skills: [{ skill: 'Mining', level: 51 }] }),
  ], ctx);
  assert.deepEqual(out.map((g) => g.skill), ['Mining', 'Slayer']);
});

test('skips requirements whose level cannot be determined', () => {
  const out = almostThere([mk({ id: 2, skills: [{ skill: 'Combat', level: 152 }] })], ctx);
  assert.deepEqual(out, []);
});

test('reports the highest level needed to unlock the whole group', () => {
  const out = almostThere([
    mk({ id: 2, skills: [{ skill: 'Slayer', level: 72 }] }),
    mk({ id: 3, skills: [{ skill: 'Slayer', level: 74 }] }),
  ], ctx);
  assert.equal(out[0].need, 74);
  assert.equal(out[0].gap, 3);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/almost-there.mjs'`

- [ ] **Step 3: Write the implementation**

Create `src/almost-there.mjs`:

```js
import { unmetRequirements } from './levels.mjs';

/**
 * Tasks blocked by exactly one skill, within maxGap levels, grouped by skill.
 * Answers "what should I train next, and what does it unlock?"
 */
export function almostThere(tasks, ctx, maxGap = 3) {
  const groups = new Map();

  for (const task of tasks) {
    if (ctx.completedIds.has(task.id)) continue;
    if (!ctx.regions.includes(task.region)) continue;

    const unmet = unmetRequirements(task, ctx.levels);
    if (unmet.length !== 1) continue;

    const [req] = unmet;
    // `have` is null when the level cannot be determined (Combat absent from
    // WikiSync). There is no gap to plan around, so skip rather than letting
    // null coerce to 0 and invent one.
    if (req.have === null) continue;

    const gap = req.level - req.have;
    if (gap <= 0 || gap > maxGap) continue;

    if (!groups.has(req.skill)) {
      groups.set(req.skill, {
        skill: req.skill,
        have: req.have,
        need: req.level,
        gap,
        taskCount: 0,
        totalPoints: 0,
        tasks: [],
      });
    }

    const g = groups.get(req.skill);
    g.tasks.push(task);
    g.taskCount++;
    g.totalPoints += task.points;
    if (req.level > g.need) {
      g.need = req.level;
      g.gap = req.level - g.have;
    }
  }

  return [...groups.values()].sort((a, b) => b.totalPoints - a.totalPoints);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 83 tests total

- [ ] **Step 5: Commit**

```bash
git add src/almost-there.mjs test/almost-there.test.mjs
git commit -m "feat: add almost-there near-miss analysis"
```

---

### Task 8: Cloudflare Worker proxy

`sync.runescape.wiki` sends no `Access-Control-Allow-Origin` header on any path, and its OPTIONS preflight returns 403. A browser therefore cannot call it directly. This Worker is required, not optional.

The routing, CORS-origin selection and cache-key logic are pure functions. They
live in a separate module so they can be unit-tested without a network call,
satisfying the no-network constraint rather than skipping coverage.

**Files:**
- Create: `worker/src/lib.mjs`, `worker/src/index.mjs`, `worker/wrangler.toml`
- Test: `test/worker-lib.test.mjs` (pure logic), plus manual deployment verification for the fetch path

**Interfaces:**
- Consumes: nothing
- Produces:
  - `ALLOWED_ORIGINS: string[]`, `UPSTREAM`, `GAMEMODE`, `UA`, `CACHE_SECONDS` from `worker/src/lib.mjs`
  - `parseRsn(pathname: string) => string | null`
  - `pickOrigin(originHeader: string) => string`
  - `cacheKeyUrl(rsn: string) => string`
  - `upstreamUrl(rsn: string) => string`
  - `GET {PROXY_BASE}/player/:rsn` → WikiSync JSON with CORS headers, or `{ code: 'NO_USER_DATA' }` passed through with its status

- [ ] **Step 1: Write the failing test for the pure logic**

Create `test/worker-lib.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRsn, pickOrigin, cacheKeyUrl, upstreamUrl, ALLOWED_ORIGINS }
  from '../worker/src/lib.mjs';

test('accepts a valid rsn path', () => {
  assert.equal(parseRsn('/player/Nubles'), 'Nubles');
});

test('accepts names with spaces, underscores and hyphens', () => {
  assert.equal(parseRsn('/player/Cool Guy_1'), 'Cool Guy_1');
  assert.equal(parseRsn('/player/a-b'), 'a-b');
});

test('rejects names longer than 12 characters', () => {
  assert.equal(parseRsn('/player/abcdefghijklm'), null);
});

test('rejects an empty name', () => {
  assert.equal(parseRsn('/player/'), null);
});

test('rejects other paths', () => {
  assert.equal(parseRsn('/'), null);
  assert.equal(parseRsn('/player/Nubles/extra'), null);
  assert.equal(parseRsn('/admin/Nubles'), null);
});

test('rejects path traversal attempts', () => {
  assert.equal(parseRsn('/player/../secret'), null);
});

test('echoes an allowed origin', () => {
  assert.equal(pickOrigin('http://localhost:8080'), 'http://localhost:8080');
});

test('falls back to the first allowed origin for unknown origins', () => {
  assert.equal(pickOrigin('https://evil.example'), ALLOWED_ORIGINS[0]);
  assert.equal(pickOrigin(''), ALLOWED_ORIGINS[0]);
});

test('cache key is case-insensitive and encoded', () => {
  assert.equal(cacheKeyUrl('NuBLes'), cacheKeyUrl('nubles'));
  assert.ok(cacheKeyUrl('Cool Guy').includes('Cool%20Guy'.toLowerCase())
    || cacheKeyUrl('Cool Guy').includes('cool%20guy'));
});

test('upstream url targets the league gamemode', () => {
  assert.equal(upstreamUrl('Nubles'),
    'https://sync.runescape.wiki/runescape/player/Nubles/LEAGUE_2');
});

test('upstream url encodes spaces', () => {
  assert.ok(upstreamUrl('Cool Guy').includes('Cool%20Guy'));
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../worker/src/lib.mjs'`

- [ ] **Step 3: Write the pure logic module**

Create `worker/src/lib.mjs`:

```js
export const UPSTREAM = 'https://sync.runescape.wiki/runescape/player';
export const GAMEMODE = 'LEAGUE_2';
export const UA = 'EquilibriumLeagueTaskTracker/1.0 (personal tool, 3 users; +https://github.com/Nubles/Equilibrium_League_Task_Tracker)';
export const CACHE_SECONDS = 300;

export const ALLOWED_ORIGINS = [
  'https://nubles.github.io',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
];

const PLAYER_PATH = /^\/player\/([A-Za-z0-9 _-]{1,12})$/;

/** Extract a RuneScape name from the request path, or null if malformed. */
export function parseRsn(pathname) {
  const match = PLAYER_PATH.exec(pathname);
  return match ? match[1] : null;
}

/** Echo the request origin when allowed, otherwise fall back to the primary. */
export function pickOrigin(originHeader) {
  return ALLOWED_ORIGINS.includes(originHeader) ? originHeader : ALLOWED_ORIGINS[0];
}

/** Cache key. Lower-cased so name capitalisation does not fragment the cache. */
export function cacheKeyUrl(rsn) {
  return `https://cache.invalid/player/${encodeURIComponent(rsn.toLowerCase())}`;
}

export function upstreamUrl(rsn) {
  return `${UPSTREAM}/${encodeURIComponent(rsn)}/${GAMEMODE}`;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 94 tests total

- [ ] **Step 5: Write the Worker**

Create `worker/src/index.mjs`:

```js
import {
  UA, CACHE_SECONDS, parseRsn, pickOrigin, cacheKeyUrl, upstreamUrl,
} from './lib.mjs';

function corsHeaders(request) {
  return {
    'Access-Control-Allow-Origin': pickOrigin(request.headers.get('Origin') || ''),
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function json(body, status, request) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(request) },
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    if (request.method !== 'GET') {
      return json({ code: 'METHOD_NOT_ALLOWED' }, 405, request);
    }

    const rsn = parseRsn(new URL(request.url).pathname);
    if (rsn === null) {
      return json({ code: 'BAD_REQUEST', error: 'Expected /player/{rsn}' }, 400, request);
    }

    const cacheKey = new Request(cacheKeyUrl(rsn));
    const cache = caches.default;
    const cached = await cache.match(cacheKey);
    if (cached) {
      const body = await cached.text();
      return new Response(body, {
        status: cached.status,
        headers: {
          'Content-Type': 'application/json',
          'X-Cache': 'HIT',
          ...corsHeaders(request),
        },
      });
    }

    let upstream;
    try {
      upstream = await fetch(upstreamUrl(rsn), {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
      });
    } catch (err) {
      return json({ code: 'UPSTREAM_UNREACHABLE', error: String(err) }, 502, request);
    }

    const text = await upstream.text();

    // Cache successes and the stable NO_USER_DATA answer alike; both are quiet
    // on the upstream and both are safe to serve briefly.
    if (upstream.status === 200 || upstream.status === 403) {
      ctx.waitUntil(cache.put(cacheKey, new Response(text, {
        status: upstream.status,
        headers: { 'Cache-Control': `max-age=${CACHE_SECONDS}` },
      })));
    }

    return new Response(text, {
      status: upstream.status,
      headers: {
        'Content-Type': 'application/json',
        'X-Cache': 'MISS',
        ...corsHeaders(request),
      },
    });
  },
};
```

- [ ] **Step 6: Write the Worker config**

Create `worker/wrangler.toml`:

```toml
name = "eq-league-proxy"
main = "src/index.mjs"
compatibility_date = "2026-08-13"
workers_dev = true
```

- [ ] **Step 7: Verify it runs locally**

Run from the `worker/` directory:

```bash
npx wrangler dev --port 8787
```

In a second terminal:

```bash
curl -s -i -H "Origin: http://localhost:8080" "http://localhost:8787/player/Nubles" | head -20
```

Expected: HTTP 403, an `Access-Control-Allow-Origin: http://localhost:8080` header, and body `{"code":"NO_USER_DATA","error":"No user data found."}`. The 403 is correct — it proves the upstream is reached and the CORS header is now present where it previously was not.

- [ ] **Step 8: Verify the bad-path guard**

```bash
curl -s "http://localhost:8787/player/way-too-long-name-here"
```

Expected: `{"code":"BAD_REQUEST","error":"Expected /player/{rsn}"}`

- [ ] **Step 9: Deploy**

Run from `worker/`:

```bash
npx wrangler deploy
```

Record the deployed URL from the output. Update `PROXY_BASE` in `src/config.mjs` to match it.

- [ ] **Step 6: Commit**

```bash
git add worker/src/lib.mjs worker/src/index.mjs worker/wrangler.toml \
        test/worker-lib.test.mjs src/config.mjs
git commit -m "feat: add Cloudflare Worker CORS proxy for WikiSync"
```

---

### Task 9: WikiSync client with cache and fallback

**Files:**
- Create: `src/wikisync.mjs`
- Test: `test/wikisync.test.mjs`

**Interfaces:**
- Consumes: `PROXY_BASE` from `src/config.mjs`
- Produces:
  - `normalisePlayer(raw) => { levels: Record<string, number>, completedIds: number[] }`
  - `fetchPlayer(rsn, { fetchImpl, storage }) => { levels, completedIds, stale: boolean, fetchedAt: string }`
  - Throws `Error` with `.code = 'NO_USER_DATA'` when WikiSync has nothing and no cache exists

The fetch function takes injected `fetchImpl` and `storage` so it is testable without network or a browser.

- [ ] **Step 1: Write the failing test**

Create `test/wikisync.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalisePlayer, fetchPlayer } from '../src/wikisync.mjs';

function memStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
  };
}

const ok = (body, status = 200) => async () => ({
  ok: status === 200, status, json: async () => body, text: async () => JSON.stringify(body),
});

test('normalises levels and task ids', () => {
  const p = normalisePlayer({ levels: { Attack: 50 }, league_tasks: [1, 2, 3] });
  assert.deepEqual(p.levels, { Attack: 50 });
  assert.deepEqual(p.completedIds, [1, 2, 3]);
});

test('tolerates missing fields', () => {
  const p = normalisePlayer({});
  assert.deepEqual(p.levels, {});
  assert.deepEqual(p.completedIds, []);
});

test('fetches and caches a successful response', async () => {
  const storage = memStorage();
  const res = await fetchPlayer('Nubles', {
    fetchImpl: ok({ levels: { Attack: 50 }, league_tasks: [7] }), storage,
  });
  assert.equal(res.stale, false);
  assert.deepEqual(res.completedIds, [7]);
  assert.ok(storage.getItem('eqleague:player:nubles'));
});

test('falls back to cache when the proxy fails', async () => {
  const storage = memStorage();
  await fetchPlayer('Nubles', {
    fetchImpl: ok({ levels: { Attack: 50 }, league_tasks: [7] }), storage,
  });
  const res = await fetchPlayer('Nubles', {
    fetchImpl: async () => { throw new Error('offline'); }, storage,
  });
  assert.equal(res.stale, true);
  assert.deepEqual(res.completedIds, [7]);
});

test('throws NO_USER_DATA when there is no data and no cache', async () => {
  const storage = memStorage();
  await assert.rejects(
    () => fetchPlayer('Ghost', {
      fetchImpl: ok({ code: 'NO_USER_DATA' }, 403), storage,
    }),
    (err) => err.code === 'NO_USER_DATA',
  );
});

test('rsn lookup is case-insensitive in the cache key', async () => {
  const storage = memStorage();
  await fetchPlayer('NuBLes', {
    fetchImpl: ok({ levels: {}, league_tasks: [1] }), storage,
  });
  assert.ok(storage.getItem('eqleague:player:nubles'));
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/wikisync.mjs'`

- [ ] **Step 3: Write the implementation**

Create `src/wikisync.mjs`:

```js
import { PROXY_BASE } from './config.mjs';

const cacheKey = (rsn) => `eqleague:player:${rsn.trim().toLowerCase()}`;

/** Reduce a WikiSync payload to the two things the ranking needs. */
export function normalisePlayer(raw) {
  return {
    levels: raw && typeof raw.levels === 'object' && raw.levels ? raw.levels : {},
    completedIds: Array.isArray(raw && raw.league_tasks) ? raw.league_tasks : [],
  };
}

function readCache(storage, rsn) {
  try {
    const cached = storage.getItem(cacheKey(rsn));
    return cached ? JSON.parse(cached) : null;
  } catch {
    return null;
  }
}

/**
 * Fetch a player's league state through the proxy.
 * Falls back to the last known good response when the proxy is unreachable.
 */
export async function fetchPlayer(rsn, { fetchImpl = fetch, storage } = {}) {
  const url = `${PROXY_BASE}/player/${encodeURIComponent(rsn.trim())}`;

  let response;
  try {
    response = await fetchImpl(url);
  } catch {
    const cached = readCache(storage, rsn);
    if (cached) return { ...cached, stale: true };
    const err = new Error('Could not reach the proxy and no cached data exists.');
    err.code = 'PROXY_UNREACHABLE';
    throw err;
  }

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    const cached = readCache(storage, rsn);
    if (cached) return { ...cached, stale: true };
    const err = new Error(body.error || 'No WikiSync data for that name.');
    err.code = body.code || 'UNKNOWN';
    throw err;
  }

  const player = normalisePlayer(body);
  const record = { ...player, fetchedAt: new Date().toISOString() };
  try {
    storage.setItem(cacheKey(rsn), JSON.stringify(record));
  } catch {
    // Storage full or unavailable — a live result is still usable.
  }
  return { ...record, stale: false };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 100 tests total

- [ ] **Step 5: Commit**

```bash
git add src/wikisync.mjs test/wikisync.test.mjs
git commit -m "feat: add WikiSync client with cache and offline fallback"
```

---

### Task 10: Page shell and app wiring

The milestone arithmetic is real logic, so it lives in its own module with unit
tests. `src/app.mjs` is then pure DOM wiring with nothing left worth testing.

**Files:**
- Create: `src/progress.mjs`, `index.html`, `styles.css`, `src/app.mjs`
- Test: `test/progress.test.mjs` (milestone maths), plus manual verification of the DOM wiring

**Interfaces:**
- Consumes: `rankTasks` from `src/ranking.mjs`, `almostThere` from `src/almost-there.mjs`, `fetchPlayer` from `src/wikisync.mjs`, `DEFAULT_WEIGHTS`/`REGION_MILESTONES`/`TROPHY_THRESHOLDS` from `src/config.mjs`
- Produces:
  - `summariseProgress(tasks, completedIds: Set<number>) => { taskCount, points, nextRegionMilestone: number|null, tasksToNextRegion: number|null, nextTrophy: number|null, pointsToNextTrophy: number|null }`
  - the running application

- [ ] **Step 1: Write the failing test for milestone maths**

Create `test/progress.test.mjs`:

```js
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/progress.mjs'`

- [ ] **Step 3: Write the implementation**

Create `src/progress.mjs`:

```js
import { REGION_MILESTONES, TROPHY_THRESHOLDS } from './config.mjs';

/** Completed-task and point totals, with distance to the next two milestones. */
export function summariseProgress(tasks, completedIds) {
  const done = tasks.filter((t) => completedIds.has(t.id));
  const points = done.reduce((sum, t) => sum + t.points, 0);

  const nextRegionMilestone = REGION_MILESTONES.find((m) => m > done.length) ?? null;
  const nextTrophy = TROPHY_THRESHOLDS.find((m) => m > points) ?? null;

  return {
    taskCount: done.length,
    points,
    nextRegionMilestone,
    tasksToNextRegion: nextRegionMilestone === null ? null : nextRegionMilestone - done.length,
    nextTrophy,
    pointsToNextTrophy: nextTrophy === null ? null : nextTrophy - points,
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 108 tests total

- [ ] **Step 5: Write the page shell**

Create `index.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Equilibrium League — Next Task</title>
<link rel="stylesheet" href="styles.css">
</head>
<body>
<header>
  <h1>Equilibrium League — Next Task</h1>
  <form id="rsn-form">
    <input id="rsn" name="rsn" placeholder="RuneScape name" maxlength="12" required>
    <button type="submit">Load</button>
  </form>
  <p id="status" role="status"></p>
</header>

<section id="setup" hidden>
  <h2>Your regions</h2>
  <p class="hint">WikiSync does not report region unlocks, so pick them here.</p>
  <div id="regions"></div>
</section>

<section id="controls" hidden>
  <h2>Strategy</h2>
  <label>
    Points <input type="range" id="pvc" min="0" max="1" step="0.05" value="0"> Task count
    <span id="pvc-label">pure points</span>
  </label>
  <label><input type="checkbox" id="blessing"> Prioritise blessing tasks</label>
  <details>
    <summary>Effort weights (estimates — tune them)</summary>
    <div id="weights"></div>
  </details>
</section>

<section id="progress" hidden></section>

<main id="results" hidden>
  <h2>Do these next</h2>
  <ol id="task-list"></ol>
  <h2>Almost there</h2>
  <ul id="almost-list"></ul>
</main>

<script type="module" src="src/app.mjs"></script>
</body>
</html>
```

- [ ] **Step 6: Write minimal styles**

Create `styles.css`:

```css
:root { color-scheme: light dark; --gap: 1rem; }
body { font: 16px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 52rem; padding: var(--gap); }
h1 { font-size: 1.4rem; }
h2 { font-size: 1.1rem; margin-top: 1.5rem; }
.hint { opacity: .7; font-size: .875rem; }
#status { min-height: 1.5em; }
#status.error { color: #c0392b; font-weight: 600; }
#status.stale { color: #b8860b; }
#regions label { display: inline-block; margin: 0 .75rem .5rem 0; }
#task-list { padding-left: 1.25rem; }
#task-list li { margin-bottom: .75rem; }
.task-name { font-weight: 600; }
.task-meta { font-size: .85rem; opacity: .75; }
.task-why { font-size: .8rem; }
.task-why ul { margin: .25rem 0; padding-left: 1rem; }
input[type=range] { vertical-align: middle; }
@media (max-width: 480px) { body { padding: .5rem; } }
```

- [ ] **Step 7: Write the app wiring**

Create `src/app.mjs`:

```js
import { rankTasks } from './ranking.mjs';
import { almostThere } from './almost-there.mjs';
import { fetchPlayer } from './wikisync.mjs';
import { DEFAULT_WEIGHTS } from './config.mjs';
import { summariseProgress } from './progress.mjs';

const ALL_REGIONS = ['Global', 'Misthalin', 'Havenhythe', 'Karamja', 'Asgarnia',
  'Kandarin', 'Fremennik', 'Wilderness', 'Desert', 'Morytania', 'Tirannwn', 'Anachronia'];
const ALWAYS = ['Global', 'Misthalin', 'Havenhythe'];
const REGION_KEY = 'eqleague:regions';
const RSN_KEY = 'eqleague:rsn';

const $ = (id) => document.getElementById(id);
let tasks = [];
let player = null;

function selectedRegions() {
  const saved = JSON.parse(localStorage.getItem(REGION_KEY) || 'null');
  return saved || ALWAYS;
}

function renderRegions() {
  const chosen = new Set(selectedRegions());
  $('regions').innerHTML = '';
  for (const region of ALL_REGIONS) {
    const locked = ALWAYS.includes(region);
    const label = document.createElement('label');
    label.innerHTML =
      `<input type="checkbox" value="${region}" ${chosen.has(region) ? 'checked' : ''} ` +
      `${locked ? 'disabled' : ''}> ${region}`;
    label.querySelector('input').addEventListener('change', (e) => {
      const next = new Set(selectedRegions());
      if (e.target.checked) next.add(region); else next.delete(region);
      localStorage.setItem(REGION_KEY, JSON.stringify([...next]));
      render();
    });
    $('regions').append(label);
  }
}

function context() {
  return {
    levels: player.levels,
    completedIds: new Set(player.completedIds),
    regions: selectedRegions(),
    weights: DEFAULT_WEIGHTS,
    pointsVsCount: Number($('pvc').value),
    blessingHunt: $('blessing').checked,
  };
}

function renderProgress(ctx) {
  const s = summariseProgress(tasks, ctx.completedIds);
  $('progress').hidden = false;
  $('progress').innerHTML =
    `<h2>Progress</h2><p><strong>${s.taskCount}</strong> tasks, ` +
    `<strong>${s.points.toLocaleString()}</strong> points.<br>` +
    (s.tasksToNextRegion === null
      ? 'All regions unlocked. '
      : `Next region unlock in ${s.tasksToNextRegion} tasks. `) +
    (s.pointsToNextTrophy === null
      ? 'All trophies earned.'
      : `Next trophy in ${s.pointsToNextTrophy.toLocaleString()} points.`) +
    `</p>`;
}

function renderTasks(ctx) {
  const ranked = rankTasks(tasks, ctx).slice(0, 50);
  $('task-list').innerHTML = '';
  for (const t of ranked) {
    const li = document.createElement('li');
    li.innerHTML =
      `<div class="task-name">${t.name}</div>` +
      `<div class="task-meta">${t.tier} &middot; ${t.points} pts &middot; ${t.region}` +
      `${t.blessing ? ' &middot; blessing' : ''}` +
      `${t.hasOther ? ` &middot; needs: ${t.otherText}` : ''}</div>` +
      `<details class="task-why"><summary>Why this rank?</summary><ul>` +
      t.breakdown.map((b) => `<li>${b}</li>`).join('') + `</ul></details>`;
    $('task-list').append(li);
  }
  if (ranked.length === 0) {
    $('task-list').innerHTML = '<li>No available tasks. Check your region selection.</li>';
  }
}

function renderAlmost(ctx) {
  const groups = almostThere(tasks, ctx).slice(0, 10);
  $('almost-list').innerHTML = groups.map((g) =>
    `<li><strong>${g.skill} ${g.have} &rarr; ${g.need}</strong> unlocks ` +
    `${g.taskCount} task${g.taskCount === 1 ? '' : 's'} worth ${g.totalPoints} points</li>`
  ).join('') || '<li>Nothing within 3 levels.</li>';
}

function render() {
  if (!player) return;
  const ctx = context();
  $('pvc-label').textContent = ctx.pointsVsCount === 0 ? 'pure points'
    : ctx.pointsVsCount === 1 ? 'pure task count'
    : `${Math.round(ctx.pointsVsCount * 100)}% count`;
  renderProgress(ctx);
  renderTasks(ctx);
  renderAlmost(ctx);
  $('setup').hidden = false;
  $('controls').hidden = false;
  $('results').hidden = false;
}

function setStatus(text, kind = '') {
  $('status').textContent = text;
  $('status').className = kind;
}

async function load(rsn) {
  setStatus('Loading…');
  try {
    player = await fetchPlayer(rsn, { storage: localStorage });
    localStorage.setItem(RSN_KEY, rsn);
    setStatus(
      player.stale
        ? `Showing cached data from ${new Date(player.fetchedAt).toLocaleString()} — the proxy was unreachable.`
        : `Loaded ${player.completedIds.length} completed tasks.`,
      player.stale ? 'stale' : '');
    render();
  } catch (err) {
    player = null;
    setStatus(
      err.code === 'NO_USER_DATA'
        ? 'No WikiSync data for that name. In game, open Settings, search "Wiki", and tick '
          + '"Send my progression data to RuneScape Wiki". It only works on Leagues worlds, '
          + 'and you must log in once after enabling it.'
        : `Could not load: ${err.message}`,
      'error');
  }
}

async function init() {
  const res = await fetch('data/tasks.json');
  tasks = (await res.json()).tasks;

  renderRegions();
  $('rsn-form').addEventListener('submit', (e) => {
    e.preventDefault();
    load($('rsn').value);
  });
  for (const id of ['pvc', 'blessing']) {
    $(id).addEventListener('input', render);
  }

  const saved = localStorage.getItem(RSN_KEY);
  if (saved) {
    $('rsn').value = saved;
    load(saved);
  }
}

init();
```

- [ ] **Step 8: Serve and verify manually**

```bash
npx http-server -p 8080 .
```

Open `http://localhost:8080`. Verify:
- The page loads with no console errors
- Entering a name with no WikiSync data shows the "Settings → search Wiki" guidance
- Region checkboxes persist across a page reload
- Moving the slider to the far right reorders the list toward easy tasks

- [ ] **Step 5: Commit**

```bash
git add src/progress.mjs test/progress.test.mjs index.html styles.css src/app.mjs
git commit -m "feat: add app shell, ranking UI and almost-there panel"
```

---

### Task 11: Deploy and verify end to end

**Files:**
- Create: `README.md`, `.github/workflows/refresh-tasks.yml`
- Test: manual end-to-end verification

- [ ] **Step 1: Write the README**

Create `README.md`:

```markdown
# Equilibrium League Task Tracker

Tells you which Equilibrium League task to do next: filtered to what your
levels and unlocked regions actually allow, then ranked by value per unit of
effort.

## Setup

1. In game, open Settings, search "Wiki", and tick **Send my progression data
   to RuneScape Wiki**. This only works on Leagues worlds.
2. Log in once on a Leagues world so data is sent.
3. Open the site and enter your RuneScape name.
4. Tick the regions you have unlocked — WikiSync does not report them.

## Development

```bash
npm test              # run all unit tests
npm run build:tasks   # refresh data/tasks.json from the wiki
```

The app has zero runtime dependencies and no build step. Modules in `src/`
are plain ES modules imported unchanged by both the browser and `node --test`.

## Architecture

- `tools/build-tasks.mjs` parses the wiki once at build time into
  `data/tasks.json`, so the app never calls the wiki at runtime.
- `worker/` is a Cloudflare Worker that proxies WikiSync, which sends no CORS
  headers and so cannot be called from a browser directly.
- Ranking is a heuristic. The effort weights in `src/config.mjs` are estimates,
  not measured data, and every ranked task shows its own score breakdown.
```

- [ ] **Step 2: Add a weekly data refresh workflow**

Create `.github/workflows/refresh-tasks.yml`:

```yaml
name: Refresh task data

on:
  schedule:
    - cron: '0 6 * * 1'
  workflow_dispatch:

jobs:
  refresh:
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - run: npm run build:tasks
      - run: npm test
      - name: Commit if changed
        run: |
          if [ -n "$(git status --porcelain data/tasks.json)" ]; then
            git config user.name "github-actions[bot]"
            git config user.email "github-actions[bot]@users.noreply.github.com"
            git add data/tasks.json
            git commit -m "chore: refresh task data from wiki"
            git push
          fi
```

- [ ] **Step 3: Push to GitHub**

The branch is already named `main`.

```bash
git remote add origin https://github.com/Nubles/Equilibrium_League_Task_Tracker.git
git push -u origin main
```

- [ ] **Step 4: Enable GitHub Pages**

In the repository settings, set Pages to deploy from the `main` branch, root
directory. Wait for the deployment, then confirm the site loads at
`https://nubles.github.io/Equilibrium_League_Task_Tracker/`.

**Check the `.mjs` MIME type before anything else.** Module scripts are rejected
outright if the server sends the wrong `Content-Type`, which would break the
whole app with only a console error to show for it:

```bash
curl -sI https://nubles.github.io/Equilibrium_League_Task_Tracker/src/app.mjs | grep -i content-type
```

Expected: `text/javascript` or `application/javascript`. If it returns
`application/octet-stream` or similar, rename every `src/*.mjs` to `src/*.js`,
update the imports in `src/app.mjs` and the `<script src>` in `index.html`, and
redeploy. Node still treats them as ES modules because `package.json` sets
`"type": "module"`, so the tests are unaffected.

- [ ] **Step 5: Verify end to end with a real account**

Open the deployed site and enter a real RSN that has WikiSync enabled. Confirm:
- Levels and completed tasks load (the status line reports a completed count)
- Ranked tasks appear and none of them are already complete
- The "Almost there" panel names real skills and level gaps

Then answer the one open question from the spec: in DevTools, inspect the
network response from the proxy and check whether the payload contains any
region field beyond `levels` and `league_tasks`. If it does, replace the manual
region picker with the synced value. If it does not, the picker stays.

- [ ] **Step 6: Commit**

```bash
git add README.md .github/workflows/refresh-tasks.yml
git commit -m "docs: add README and weekly task data refresh workflow"
git push
```

---

## Self-review notes

**Spec coverage.** Parser and nested-pipe trap → Tasks 1–3. Build-time data with
zero runtime wiki traffic → Task 4. Pseudo-skills → Task 5. Hard filters, effort
model, scoring, tunable and visible weights, score breakdowns → Task 6. "Almost
there" → Task 7. Mandatory proxy with caching and honest User-Agent → Task 8.
`NO_USER_DATA` guidance, stale-cache fallback, manual-entry degradation path →
Task 9 (fallback) and Task 10 (guidance). Region picker for the unresolved
question → Task 10, resolved in Task 11 Step 5. Testing requirements → every
task. Out-of-scope items are absent, as intended.

**Pre-flight amendment (2026-08-13).** Tasks 8 and 10 originally carried no
automated tests. Their pure logic — the Worker's path parsing, CORS origin
selection and cache keys, and the app's milestone arithmetic — was extracted into
`worker/src/lib.mjs` and `src/progress.mjs` and unit-tested. No network is
involved, so the no-network constraint still holds. Only genuinely untestable
DOM wiring and live deployment remain as manual steps.

**Known gap, accepted.** The spec lists "degrade to manual level entry and manual
task ticking" if the wiki withdraws access. Tasks 9 and 10 implement the
stale-cache half of that. Full manual entry is deliberately deferred: it is only
needed if access is actually withdrawn, building it now is speculative, and the
architecture already isolates it behind `fetchPlayer` returning
`{levels, completedIds}` — any manual editor simply produces the same shape.
