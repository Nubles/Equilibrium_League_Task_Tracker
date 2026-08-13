# Equilibrium League Task Advisor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a static web app that tells three named players which Equilibrium League task to do next, ranked by value, filtered to what they can actually complete right now.

**Architecture:** A build-time Node script parses the RuneScape wiki's task page into a committed `data/tasks.json`. A dependency-free static frontend on GitHub Pages loads that JSON, takes the player's levels and completed tasks from local input stored in `localStorage`, and ranks client-side. **The app makes no network requests at runtime** beyond loading its own `data/tasks.json`. Ranking logic lives in plain ES modules imported unchanged by both the browser and the Node test runner, so there is no build step and no bundler.

**Tech Stack:** Node 20+ (built-in `node:test`, built-in `fetch`), vanilla ES modules, zero runtime dependencies, GitHub Pages.

## Global Constraints

- **Node >= 20** — required for the built-in test runner and global `fetch`.
- **The test script is exactly `node --test`** (bare, no path argument). On Node
  25 / Windows, `node --test test/` fails with `Cannot find module ...\test` —
  the directory is treated as the entry script. Bare `node --test` uses built-in
  auto-discovery and needs no glob, so it behaves identically in PowerShell and
  bash. Always verify work with `npm test`, never by running a single test file.
- **Zero runtime dependencies.** No npm packages in `src/` or `tools/`.
- **ES modules everywhere.** `.mjs` extension, `"type": "module"` in `package.json`. Every module in `src/` must import cleanly in both Node and a browser.
- **Tests must never hit the network.** All parser tests run against committed fixtures. Any test that would require a live HTTP call is instead a manual verification step.
- **Point values are exact:** easy 10, medium 30, hard 80, elite 200, master 400.
- **Region unlock milestones (task _count_):** 50, 175, 300, 450.
- **Trophy thresholds (league _points_):** 2,000 / 4,000 / 10,000 / 17,000 / 25,000 / 35,000 / 48,000.
- **Relic thresholds (league _points_):** 10 / 750 / 1,750 / 3,500 / 6,000 / 12,000 / 20,000.
- **Canonical region names**, exactly as they appear in the wikitext: `Global`, `Misthalin`, `Havenhythe`, `Karamja`, `Asgarnia`, `Kandarin`, `Fremennik`, `Wilderness`, `Desert`, `Morytania`, `Tirannwn`, `Anachronia`.
- **No player-data API is available.** WikiSync returns `403 Please do not use WikiSync in your own projects`. Do not call it, and do not attempt to work around the block by changing the User-Agent, spoofing an origin, or scraping the wiki's rendered page. Jagex's hiscores do not substitute: the main hiscores return the player's *main* account rather than the league save, and the Leagues hiscores publish league points only — no skill levels, no task completions.
- **The only outbound request in the whole project** is `tools/build-tasks.mjs` fetching the wiki task page, and only when a human runs it. Its User-Agent must be descriptive and carry contact details. Never send an anonymous or spoofed UA.
- **The dataset must parse to exactly 1,152 tasks.** Any parser change that alters this count is a regression.

## Departures from the approved spec

The first is forced; the other two simplify without losing capability. All are flagged here so they are not mistaken for drift.

0. **WikiSync integration is removed entirely (2026-08-13).** The endpoint now answers `403 Please do not use WikiSync in your own projects` — an explicit, in-band refusal that appeared once a request identified itself honestly as a third-party tool. Alternatives were investigated and all ruled out: Jagex's `index_lite.ws` hiscores work but return the *main* account rather than the league save; `m=hiscore_league` is not a real endpoint; the Leagues hiscores at `rs.runescape.com` are server-rendered and expose league points and rank only, with no skill levels and no completions (verified by network capture — there is no data API, and no skill categories exist). Completed task ids exist nowhere but WikiSync. Manual entry, which the spec already mandated as the required degradation path, therefore becomes the primary path, and the Cloudflare Worker proxy is dropped.

1. **`items: []` becomes `otherText` + `hasOther`.** The spec proposed parsing `other=` into a structured item array. Real values like `875 [[coins]]`, `Materials to make a [[ring of duelling]]`, and `See [[Pineapple Punch]] for ingredients` do not decompose into clean item lists without losing quantities and intent. Ranking only needs "does this require gathering something" (a boolean); the UI only needs readable text. Structured items are YAGNI.
2. **The "region push" and "trophy push" toggles become one slider.** They are opposite ends of a single axis — count-optimisation versus points-optimisation — so a `pointsVsCount` slider from 0.0 (pure points) to 1.0 (pure count) subsumes both and is strictly more expressive. The blessing multiplier stays a separate toggle because it is genuinely orthogonal.

## File Structure

| Path | Responsibility |
|---|---|
| `package.json` | Module type, Node engine floor, `test` and `build:tasks` scripts |
| `.gitignore` | `node_modules/`, `.claude/`, `.wrangler/`, `.superpowers/` |
| `src/split-pipes.mjs` | Depth-aware `\|` splitter — the one genuinely tricky parsing primitive |
| `src/strip-markup.mjs` | Wiki markup → readable plain text |
| `src/parse-tasks.mjs` | Wikitext → task records (uses the two modules above) |
| `src/levels.mjs` | Player level lookup incl. the `Total level` / `Combat` / `Combat level` pseudo-skills |
| `src/ranking.mjs` | Hard filters, effort model, scoring, sorting |
| `src/almost-there.mjs` | Near-miss analysis grouped by skill |
| `src/player-state.mjs` | Levels, completions and regions: validation, `localStorage`, import/export |
| `src/progress.mjs` | Completed totals and distance to the next region and trophy milestones |
| `src/config.mjs` | Default effort weights and the milestone thresholds |
| `src/app.mjs` | DOM wiring only — no logic worth testing |
| `tools/build-tasks.mjs` | Fetch wiki, run parser, write `data/tasks.json` |
| `data/tasks.json` | Committed build output, the app's only data source |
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

`Total level`, `Combat` and `Combat level` appear in requirements but are not real skills. A player may not have entered their combat level, in which case those requirements are undeterminable and must be treated as unmet rather than silently assumed met — showing a task the player cannot do is worse than omitting one they can.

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

test('"Combat level" is an alias for Combat', () => {
  assert.equal(effectiveLevel('Combat level', { ...levels, Combat: 100 }), 100);
  assert.equal(effectiveLevel('Combat level', levels), null);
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
// The wiki spells the combat-level requirement two ways: {{Skillreq|Combat|N}}
// on 6 rows and {{Skillreq|Combat level|50}} on one. Treating them as different
// skills would leave that row permanently unsatisfiable, since "Combat level"
// would fall through to the real-skill branch and resolve to an untrained 1.
const PSEUDO = new Set(['Total level', 'Combat', 'Combat level']);

/**
 * Resolve a requirement's skill name against a player's level map.
 * Returns null when the value cannot be determined (combat level not entered).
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
  if (skill === 'Combat' || skill === 'Combat level') {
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
Expected: PASS — 59 tests total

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
Expected: PASS — 75 tests total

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
    // not entered). There is no gap to plan around, so skip rather than letting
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
Expected: PASS — 84 tests total

- [ ] **Step 5: Commit**

```bash
git add src/almost-there.mjs test/almost-there.test.mjs
git commit -m "feat: add almost-there near-miss analysis"
```

---

### Task 8: Player state store

Replaces the WikiSync client and Cloudflare Worker, both dropped. WikiSync now
returns `403 Please do not use WikiSync in your own projects`, and no other
source publishes league skill levels or completed task ids. State is therefore
entered by hand and kept in `localStorage`. **The app fetches nothing at
runtime.**

**Files:**
- Create: `src/player-state.mjs`
- Test: `test/player-state.test.mjs`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `SKILLS: string[]` — the 29 real skills, exactly as the task data names them
  - `MIN_LEVEL = 1`, `MAX_LEVEL = 152`, `ENTERABLE` (`SKILLS` + `Combat`), `ALWAYS_UNLOCKED = ['Global','Misthalin','Havenhythe']`
  - `emptyState() => { levels: {}, completedIds: [], regions: string[] }`
  - `setLevel(state, skill, level) => state` — immutable, throws on bad input
  - `toggleTask(state, id) => state` — immutable
  - `setRegions(state, regions) => state` — immutable, always re-adds the unlocked-by-default regions
  - `parseTaskIds(text) => number[]` — pasted ids, any separator
  - `exportState(state) => string`, `importState(text) => state`
  - `loadState(storage) => state`, `saveState(storage, state) => void`

- [ ] **Step 1: Write the failing test**

Create `test/player-state.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SKILLS, ENTERABLE, MAX_LEVEL, emptyState, setLevel, toggleTask, setRegions,
  parseTaskIds, exportState, importState, loadState, saveState,
} from '../src/player-state.mjs';

function memStorage(seed) {
  const map = new Map(seed ? [['eqleague:state', seed]] : []);
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
  };
}

test('there are 29 real skills', () => {
  assert.equal(SKILLS.length, 29);
  assert.ok(SKILLS.includes('Necromancy'));
  assert.ok(!SKILLS.includes('Combat'));
  assert.ok(!SKILLS.includes('Total level'));
});

test('Combat is enterable even though it is not a skill', () => {
  assert.ok(ENTERABLE.includes('Combat'));
  assert.equal(ENTERABLE.length, 30);
  assert.equal(setLevel(emptyState(), 'Combat', 152).levels.Combat, 152);
});

test('the level ceiling admits combat 152 and Invention 150', () => {
  assert.equal(MAX_LEVEL, 152);
  assert.equal(setLevel(emptyState(), 'Invention', 150).levels.Invention, 150);
  assert.throws(() => setLevel(emptyState(), 'Slayer', 153), /Slayer/);
});

test('empty state starts with the three always-unlocked regions', () => {
  const s = emptyState();
  assert.deepEqual(s.levels, {});
  assert.deepEqual(s.completedIds, []);
  assert.deepEqual(s.regions, ['Global', 'Misthalin', 'Havenhythe']);
});

test('setLevel records a level', () => {
  assert.equal(setLevel(emptyState(), 'Slayer', 73).levels.Slayer, 73);
});

test('setLevel does not mutate the original state', () => {
  const before = emptyState();
  setLevel(before, 'Slayer', 73);
  assert.deepEqual(before.levels, {});
});

test('setLevel rejects an unknown skill', () => {
  assert.throws(() => setLevel(emptyState(), 'Sailing', 50), /Sailing/);
});

test('setLevel rejects an out-of-range level', () => {
  assert.throws(() => setLevel(emptyState(), 'Slayer', 0), /Slayer/);
  assert.throws(() => setLevel(emptyState(), 'Slayer', 999), /Slayer/);
});

test('setLevel rejects a non-integer level', () => {
  assert.throws(() => setLevel(emptyState(), 'Slayer', 73.5), /Slayer/);
  assert.throws(() => setLevel(emptyState(), 'Slayer', 'abc'), /Slayer/);
});

test('toggleTask adds then removes', () => {
  const on = toggleTask(emptyState(), 482);
  assert.deepEqual(on.completedIds, [482]);
  assert.deepEqual(toggleTask(on, 482).completedIds, []);
});

test('toggleTask keeps ids unique and sorted', () => {
  let s = emptyState();
  for (const id of [900, 12, 900, 3]) s = toggleTask(s, id);
  assert.deepEqual(s.completedIds, [3, 12]);
});

test('toggleTask accepts id 0', () => {
  assert.deepEqual(toggleTask(emptyState(), 0).completedIds, [0]);
});

test('setRegions always keeps the default-unlocked regions', () => {
  const s = setRegions(emptyState(), ['Desert']);
  assert.ok(s.regions.includes('Global'));
  assert.ok(s.regions.includes('Misthalin'));
  assert.ok(s.regions.includes('Havenhythe'));
  assert.ok(s.regions.includes('Desert'));
});

test('parseTaskIds accepts commas, spaces and newlines', () => {
  assert.deepEqual(parseTaskIds('482, 483\n1200 7'), [7, 482, 483, 1200]);
});

test('parseTaskIds dedupes and sorts', () => {
  assert.deepEqual(parseTaskIds('9,9,1'), [1, 9]);
});

test('parseTaskIds returns empty for empty input', () => {
  assert.deepEqual(parseTaskIds(''), []);
  assert.deepEqual(parseTaskIds('   '), []);
});

test('importState drops unknown skills and out-of-range levels', () => {
  const s = importState(JSON.stringify({
    levels: { Slayer: 73, Sailing: 50, Magic: 999 },
    completedIds: [5, 5, -1, 2.5, 3],
    regions: ['Desert', 42],
  }));
  assert.deepEqual(s.levels, { Slayer: 73 });
  assert.deepEqual(s.completedIds, [3, 5]);
  assert.ok(s.regions.includes('Desert'));
  assert.ok(!s.regions.includes(42));
});

test('export then import round-trips', () => {
  let s = setLevel(emptyState(), 'Slayer', 73);
  s = toggleTask(s, 482);
  s = setRegions(s, ['Desert']);
  assert.deepEqual(importState(exportState(s)), s);
});

test('loadState returns empty state when storage is empty', () => {
  assert.deepEqual(loadState(memStorage()), emptyState());
});

test('loadState survives malformed stored JSON', () => {
  assert.deepEqual(loadState(memStorage('{not json')), emptyState());
});

test('saveState then loadState preserves the state', () => {
  const storage = memStorage();
  const s = toggleTask(setLevel(emptyState(), 'Magic', 81), 482);
  saveState(storage, s);
  assert.deepEqual(loadState(storage), s);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/player-state.mjs'`

- [ ] **Step 3: Write the implementation**

Create `src/player-state.mjs`:

```js
const KEY = 'eqleague:state';

/**
 * The 29 real skills, spelled exactly as the wiki task requirements spell them.
 * A mismatch here would silently fail to satisfy requirements, so this list is
 * taken from the parsed dataset rather than typed from memory.
 */
export const SKILLS = [
  'Agility', 'Archaeology', 'Attack', 'Constitution', 'Construction', 'Cooking',
  'Crafting', 'Defence', 'Divination', 'Dungeoneering', 'Farming', 'Firemaking',
  'Fishing', 'Fletching', 'Herblore', 'Hunter', 'Invention', 'Magic', 'Mining',
  'Necromancy', 'Prayer', 'Ranged', 'Runecrafting', 'Slayer', 'Smithing',
  'Strength', 'Summoning', 'Thieving', 'Woodcutting',
];

/**
 * Combat is not a skill, but it gates 7 tasks and cannot be derived reliably
 * here, so the player enters it alongside the skills. `levels.Combat` is what
 * src/levels.mjs reads for both the "Combat" and "Combat level" requirements.
 */
export const ENTERABLE = [...SKILLS, 'Combat'];

export const MIN_LEVEL = 1;
// 152 rather than 120: Invention reaches 150 and combat level reaches 152.
export const MAX_LEVEL = 152;
export const ALWAYS_UNLOCKED = ['Global', 'Misthalin', 'Havenhythe'];

export function emptyState() {
  return { levels: {}, completedIds: [], regions: [...ALWAYS_UNLOCKED] };
}

export function setLevel(state, skill, level) {
  if (!ENTERABLE.includes(skill)) {
    throw new Error(`Unknown skill: ${skill}`);
  }
  if (!Number.isInteger(level) || level < MIN_LEVEL || level > MAX_LEVEL) {
    throw new Error(
      `Level for ${skill} must be a whole number ${MIN_LEVEL}-${MAX_LEVEL}, got ${level}`);
  }
  return { ...state, levels: { ...state.levels, [skill]: level } };
}

export function toggleTask(state, id) {
  const ids = new Set(state.completedIds);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { ...state, completedIds: [...ids].sort((a, b) => a - b) };
}

export function setRegions(state, regions) {
  return { ...state, regions: [...new Set([...ALWAYS_UNLOCKED, ...regions])] };
}

/** Parse pasted task ids. Any non-digit run separates them. */
export function parseTaskIds(text) {
  if (!text) return [];
  const ids = String(text)
    .split(/\D+/)
    .filter((token) => token !== '')
    .map(Number);
  return [...new Set(ids)].sort((a, b) => a - b);
}

export function exportState(state) {
  return JSON.stringify(state, null, 2);
}

/**
 * Rebuild a state from untrusted JSON, discarding anything that does not fit.
 * loadState routes through here too, so a corrupted or hand-edited localStorage
 * value can never put an invalid level or id into the running app.
 */
export function importState(text) {
  const raw = JSON.parse(text);
  const state = emptyState();

  if (raw && typeof raw.levels === 'object' && raw.levels !== null) {
    for (const [skill, level] of Object.entries(raw.levels)) {
      if (ENTERABLE.includes(skill)
        && Number.isInteger(level)
        && level >= MIN_LEVEL
        && level <= MAX_LEVEL) {
        state.levels[skill] = level;
      }
    }
  }

  if (Array.isArray(raw?.completedIds)) {
    const ids = raw.completedIds.filter((id) => Number.isInteger(id) && id >= 0);
    state.completedIds = [...new Set(ids)].sort((a, b) => a - b);
  }

  if (Array.isArray(raw?.regions)) {
    const named = raw.regions.filter((r) => typeof r === 'string');
    state.regions = [...new Set([...ALWAYS_UNLOCKED, ...named])];
  }

  return state;
}

export function loadState(storage) {
  try {
    const raw = storage.getItem(KEY);
    return raw ? importState(raw) : emptyState();
  } catch {
    return emptyState();
  }
}

export function saveState(storage, state) {
  storage.setItem(KEY, exportState(state));
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 105 tests total

- [ ] **Step 5: Commit**

```bash
git add src/player-state.mjs test/player-state.test.mjs
git commit -m "feat: add local player state store with validation and import/export"
```

---

### Task 9: Progress summary

**Files:**
- Create: `src/progress.mjs`
- Test: `test/progress.test.mjs`

**Interfaces:**
- Consumes: `REGION_MILESTONES`, `TROPHY_THRESHOLDS` from `src/config.mjs`
- Produces: `summariseProgress(tasks, completedIds: Set<number>) => { taskCount, points, nextRegionMilestone: number|null, tasksToNextRegion: number|null, nextTrophy: number|null, pointsToNextTrophy: number|null }`

- [ ] **Step 1: Write the failing test**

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
Expected: PASS — 113 tests total

- [ ] **Step 5: Commit**

```bash
git add src/progress.mjs test/progress.test.mjs
git commit -m "feat: add progress and milestone summary"
```

---

### Task 10: Page shell and app wiring

**Files:**
- Create: `index.html`, `styles.css`, `src/app.mjs`
- Test: manual (DOM wiring only — every piece of logic it calls is already unit-tested)

**Interfaces:**
- Consumes: `rankTasks` from `src/ranking.mjs`, `almostThere` from `src/almost-there.mjs`, `summariseProgress` from `src/progress.mjs`, `DEFAULT_WEIGHTS` from `src/config.mjs`, and the whole of `src/player-state.mjs`
- Produces: the running application

- [ ] **Step 1: Write the page shell**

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
  <p id="status" role="status"></p>
</header>

<section id="progress"></section>

<details id="setup" open>
  <summary>Your levels and regions</summary>
  <p class="hint">
    Nothing is fetched from the wiki or from Jagex — enter your league levels here.
    Everything is stored in this browser only. <strong>Combat</strong> is your combat
    level, not a skill; seven tasks are gated on it.
  </p>
  <div id="skills"></div>
  <h3>Unlocked regions</h3>
  <div id="regions"></div>
  <h3>Backup</h3>
  <p class="hint">Paste completed task ids (any separator), or move your data between devices.</p>
  <textarea id="paste-ids" rows="2" placeholder="482, 483, 1200"></textarea>
  <button id="add-ids" type="button">Mark these complete</button>
  <button id="export" type="button">Export</button>
  <button id="import" type="button">Import</button>
</details>

<section id="controls">
  <h2>Strategy</h2>
  <label>
    Points <input type="range" id="pvc" min="0" max="1" step="0.05" value="0"> Task count
    <span id="pvc-label">pure points</span>
  </label>
  <label><input type="checkbox" id="blessing"> Prioritise blessing tasks</label>
</section>

<main>
  <h2>Do these next</h2>
  <ol id="task-list"></ol>
  <h2>Almost there</h2>
  <ul id="almost-list"></ul>
</main>

<script type="module" src="src/app.mjs"></script>
</body>
</html>
```

- [ ] **Step 2: Write the styles**

Create `styles.css`:

```css
:root { color-scheme: light dark; }
body { font: 16px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 54rem; padding: 1rem; }
h1 { font-size: 1.4rem; }
h2 { font-size: 1.1rem; margin-top: 1.5rem; }
h3 { font-size: .95rem; margin-bottom: .25rem; }
.hint { opacity: .7; font-size: .875rem; }
#status { min-height: 1.5em; }
#status.error { color: #c0392b; font-weight: 600; }
#skills { display: grid; grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr)); gap: .35rem; }
#skills label { display: flex; justify-content: space-between; gap: .4rem; font-size: .85rem; }
#skills input { width: 3.6rem; }
#regions label { display: inline-block; margin: 0 .75rem .4rem 0; }
textarea { width: 100%; box-sizing: border-box; }
button { margin: .25rem .25rem .25rem 0; }
#task-list { padding-left: 1.25rem; }
#task-list li { margin-bottom: .8rem; }
.task-name { font-weight: 600; }
.task-meta { font-size: .85rem; opacity: .75; }
.task-why { font-size: .8rem; }
.task-why ul { margin: .25rem 0; padding-left: 1rem; }
@media (max-width: 480px) { body { padding: .5rem; } }
```

- [ ] **Step 3: Write the app wiring**

Create `src/app.mjs`:

```js
import { rankTasks } from './ranking.mjs';
import { almostThere } from './almost-there.mjs';
import { summariseProgress } from './progress.mjs';
import { DEFAULT_WEIGHTS } from './config.mjs';
import {
  ENTERABLE, MIN_LEVEL, MAX_LEVEL, ALWAYS_UNLOCKED,
  loadState, saveState, setLevel, toggleTask, setRegions,
  parseTaskIds, exportState, importState,
} from './player-state.mjs';

const ALL_REGIONS = ['Global', 'Misthalin', 'Havenhythe', 'Karamja', 'Asgarnia',
  'Kandarin', 'Fremennik', 'Wilderness', 'Desert', 'Morytania', 'Tirannwn', 'Anachronia'];

const $ = (id) => document.getElementById(id);
let tasks = [];
let state = null;

function setStatus(text, kind = '') {
  $('status').textContent = text;
  $('status').className = kind;
}

function commit(next) {
  state = next;
  saveState(localStorage, state);
  render();
}

function context() {
  return {
    levels: state.levels,
    completedIds: new Set(state.completedIds),
    regions: state.regions,
    weights: DEFAULT_WEIGHTS,
    pointsVsCount: Number($('pvc').value),
    blessingHunt: $('blessing').checked,
  };
}

function renderSkills() {
  // ENTERABLE, not SKILLS: combat level is not a skill but gates 7 tasks, and
  // omitting it would leave every one of them permanently unreachable.
  $('skills').innerHTML = '';
  for (const skill of ENTERABLE) {
    const label = document.createElement('label');
    label.textContent = skill;
    const input = document.createElement('input');
    input.type = 'number';
    input.min = String(MIN_LEVEL);
    input.max = String(MAX_LEVEL);
    input.value = state.levels[skill] ?? '';
    input.addEventListener('change', () => {
      const value = Number(input.value);
      try {
        commit(setLevel(state, skill, value));
        setStatus(`${skill} set to ${value}.`);
      } catch (err) {
        setStatus(err.message, 'error');
        input.value = state.levels[skill] ?? '';
      }
    });
    label.append(input);
    $('skills').append(label);
  }
}

function renderRegions() {
  $('regions').innerHTML = '';
  for (const region of ALL_REGIONS) {
    const fixed = ALWAYS_UNLOCKED.includes(region);
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = state.regions.includes(region);
    box.disabled = fixed;
    box.addEventListener('change', () => {
      const next = box.checked
        ? [...state.regions, region]
        : state.regions.filter((r) => r !== region);
      commit(setRegions(state, next));
    });
    label.append(box, ` ${region}`);
    $('regions').append(label);
  }
}

function renderProgress(ctx) {
  const s = summariseProgress(tasks, ctx.completedIds);
  $('progress').innerHTML =
    `<h2>Progress</h2><p><strong>${s.taskCount}</strong> of ${tasks.length} tasks, ` +
    `<strong>${s.points.toLocaleString()}</strong> points.<br>` +
    (s.tasksToNextRegion === null
      ? 'All region milestones reached. '
      : `Next region unlock in ${s.tasksToNextRegion} tasks. `) +
    (s.pointsToNextTrophy === null
      ? 'All trophies earned.'
      : `Next trophy in ${s.pointsToNextTrophy.toLocaleString()} points.`) +
    '</p>';
}

function renderTasks(ctx) {
  const ranked = rankTasks(tasks, ctx).slice(0, 50);
  $('task-list').innerHTML = '';

  if (ranked.length === 0) {
    const empty = document.createElement('li');
    empty.textContent = 'No available tasks. Add your levels above, or unlock more regions.';
    $('task-list').append(empty);
    return;
  }

  // Built with textContent rather than innerHTML: task names and requirements
  // come from the wiki, and 6 real fields already contain "&" (for example
  // "Defeat Zemouregal & Vorkath"). Interpolating those into markup would be
  // wrong today and unsafe if a future edit ever introduced a tag.
  for (const t of ranked) {
    const li = document.createElement('li');

    const name = document.createElement('div');
    name.className = 'task-name';
    name.textContent = t.name;

    const meta = document.createElement('div');
    meta.className = 'task-meta';
    const bits = [t.tier, `${t.points} pts`, t.region];
    if (t.blessing) bits.push('blessing');
    if (t.hasOther) bits.push(`needs: ${t.otherText}`);
    meta.textContent = bits.join(' · ');

    const why = document.createElement('details');
    why.className = 'task-why';
    const summary = document.createElement('summary');
    summary.textContent = 'Why this rank?';
    const reasons = document.createElement('ul');
    for (const line of t.breakdown) {
      const item = document.createElement('li');
      item.textContent = line;
      reasons.append(item);
    }
    why.append(summary, reasons);

    const done = document.createElement('button');
    done.type = 'button';
    done.textContent = 'Done';
    done.addEventListener('click', () => commit(toggleTask(state, t.id)));

    const body = document.createElement('div');
    body.append(name, meta, why);
    li.append(body, done);
    $('task-list').append(li);
  }
}

function renderAlmost(ctx) {
  const groups = almostThere(tasks, ctx).slice(0, 10);
  $('almost-list').innerHTML = '';

  if (groups.length === 0) {
    const li = document.createElement('li');
    li.textContent = 'Nothing within 3 levels.';
    $('almost-list').append(li);
    return;
  }

  for (const g of groups) {
    const li = document.createElement('li');
    const head = document.createElement('strong');
    head.textContent = `${g.skill} ${g.have} → ${g.need}`;
    li.append(head,
      ` unlocks ${g.taskCount} task${g.taskCount === 1 ? '' : 's'} worth ${g.totalPoints} points`);
    $('almost-list').append(li);
  }
}

function render() {
  const ctx = context();
  $('pvc-label').textContent = ctx.pointsVsCount === 0 ? 'pure points'
    : ctx.pointsVsCount === 1 ? 'pure task count'
    : `${Math.round(ctx.pointsVsCount * 100)}% count`;
  renderProgress(ctx);
  renderTasks(ctx);
  renderAlmost(ctx);
}

function wireBackup() {
  $('add-ids').addEventListener('click', () => {
    const ids = parseTaskIds($('paste-ids').value);
    if (ids.length === 0) {
      setStatus('No task ids found in that text.', 'error');
      return;
    }
    const known = new Set(tasks.map((t) => t.id));
    const merged = new Set(state.completedIds);
    let added = 0;
    let unknown = 0;
    for (const id of ids) {
      if (!known.has(id)) { unknown++; continue; }
      if (!merged.has(id)) { merged.add(id); added++; }
    }
    commit({ ...state, completedIds: [...merged].sort((a, b) => a - b) });
    $('paste-ids').value = '';
    setStatus(`Marked ${added} new task${added === 1 ? '' : 's'} complete`
      + (unknown ? `, ignored ${unknown} unrecognised id${unknown === 1 ? '' : 's'}.` : '.'));
  });

  // Both clipboard handlers need a failure path. The API is undefined outside a
  // secure context and rejects on a denied permission — mundane, not adversarial.
  $('export').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(exportState(state));
      setStatus('Copied your data to the clipboard.');
    } catch {
      setStatus('Could not write to the clipboard. Browsers block it outside HTTPS.', 'error');
    }
  });

  $('import').addEventListener('click', async () => {
    try {
      commit(importState(await navigator.clipboard.readText()));
      renderSkills();
      renderRegions();
      setStatus('Imported from the clipboard.');
    } catch {
      setStatus('Clipboard did not contain valid exported data.', 'error');
    }
  });
}

async function init() {
  // The app is meaningless without the dataset, so fail visibly rather than
  // leaving an empty page and an unhandled rejection in the console.
  try {
    const res = await fetch('data/tasks.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    tasks = (await res.json()).tasks;
  } catch (err) {
    setStatus(`Could not load task data (${err.message}). Try reloading.`, 'error');
    return;
  }

  state = loadState(localStorage);
  renderSkills();
  renderRegions();
  wireBackup();

  for (const id of ['pvc', 'blessing']) {
    $(id).addEventListener('input', render);
  }

  render();
  if (Object.keys(state.levels).length === 0) {
    setStatus('Enter your league levels above to get recommendations.');
  }
}

init();
```

- [ ] **Step 4: Serve and verify manually**

```bash
npx http-server -p 8080 .
```

Open `http://localhost:8080` and verify:
- The page loads with no console errors and shows 29 skill inputs
- Entering a level updates the ranked list; entering `0` or `200` shows an error and reverts
- Ticking **Done** on a task removes it from the list and increments the progress counts
- Region checkboxes persist across a reload; Global/Misthalin/Havenhythe cannot be unticked
- Pasting `482, 483` and pressing **Mark these complete** reports how many were added
- Moving the slider to the far right reorders the list toward easy tasks

- [ ] **Step 5: Commit**

```bash
git add index.html styles.css src/app.mjs
git commit -m "feat: add app shell, level entry, ranking UI and almost-there panel"
```

---

### Task 11: Document and deploy

**Files:**
- Create: `README.md`, `.github/workflows/refresh-tasks.yml`
- Test: manual end-to-end verification

- [ ] **Step 1: Write the README**

Create `README.md`:

```markdown
# Equilibrium League Task Tracker

Tells you which Equilibrium League task to do next: filtered to what your levels
and unlocked regions actually allow, then ranked by value per unit of effort.

## Setup

1. Open the site and enter your league skill levels.
2. Tick the regions you have unlocked.
3. Press **Done** on tasks as you complete them.

Your data stays in your browser. Use **Export** / **Import** to move it between
devices or share it.

## Why manual entry

The wiki's WikiSync API is the only place completed league task ids exist, and it
refuses third-party use:

> Please do not use WikiSync in your own projects.

Jagex's own hiscores do not help either — the main hiscores return your *main*
account rather than your league save, and the Leagues hiscores publish league
points only, with no skill levels and no task completions. So there is nothing to
sync from, and the app fetches nothing at runtime.

## Development

```bash
npm test              # run all unit tests
npm run build:tasks   # refresh data/tasks.json from the wiki
```

Zero runtime dependencies and no build step. Modules in `src/` are plain ES
modules imported unchanged by both the browser and `node --test`.

`tools/build-tasks.mjs` is the only thing that talks to the wiki, and only when
you run it. It rewrites `data/tasks.json` only when the task data actually
changed.

## Ranking is a heuristic

The effort weights in `src/config.mjs` are estimates, not measured data. Every
ranked task shows a "Why this rank?" breakdown so you can judge it yourself.
```

- [ ] **Step 2: Add the weekly data refresh workflow**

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
directory. Wait for deployment, then confirm the site loads at
`https://nubles.github.io/Equilibrium_League_Task_Tracker/`.

**Check the `.mjs` MIME type first.** Module scripts are rejected outright if the
server sends the wrong `Content-Type`, which would break the whole app with only
a console error to show for it:

```bash
curl -sI https://nubles.github.io/Equilibrium_League_Task_Tracker/src/app.mjs | grep -i content-type
```

Expected: `text/javascript` or `application/javascript`. If it returns
`application/octet-stream` or similar, rename every `src/*.mjs` to `src/*.js`,
update the imports in `src/app.mjs` and the `<script src>` in `index.html`, and
redeploy. Node still treats them as ES modules because `package.json` sets
`"type": "module"`, so the tests are unaffected.

- [ ] **Step 5: Verify end to end on the deployed site**

- Enter a handful of real levels and confirm the ranked list changes sensibly
- Mark a task done and reload — it must stay done
- Export, clear the browser's site data, then Import — state must come back intact
- Check on a phone: the skill grid and task list must not scroll horizontally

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
model, scoring, tunable weights, score breakdowns → Task 6. "Almost there" →
Task 7. Player state, validation and import/export → Task 8. Milestone
arithmetic → Task 9. UI → Task 10. Deployment and docs → Task 11.

**Pivot (2026-08-13).** The spec's WikiSync integration is gone. The endpoint now
returns `403 Please do not use WikiSync in your own projects`, an explicit
in-band refusal. Investigated alternatives and ruled all out: Jagex's main
hiscores return the main account rather than the league save; `m=hiscore_league`
is not a real endpoint; the Leagues hiscores are server-rendered and publish
league points only, with no skill levels and no task completions. Completed task
ids exist nowhere but WikiSync. Manual entry — which the spec already required as
the mandatory degradation path — is therefore the primary path, and the
Cloudflare Worker proxy is dropped entirely. The app now makes no network
requests at runtime beyond loading its own `data/tasks.json`.

**Earlier amendment.** Tasks originally carrying no automated tests had their pure
logic extracted and unit-tested. Only genuinely untestable DOM wiring and live
deployment remain manual.
