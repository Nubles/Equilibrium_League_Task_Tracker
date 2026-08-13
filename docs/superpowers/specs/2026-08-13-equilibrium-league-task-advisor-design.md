# Equilibrium League Task Advisor — Design

**Date:** 2026-08-13
**Status:** Approved
**Repo:** `Nubles/Equilibrium_League_Task_Tracker` (currently empty)

## Problem

RuneScape's Equilibrium League (10 Aug – 21 Sep 2026) has 1,152 tasks across 12 regions. Existing
tools — [cape-tracker](https://equilibrium.cape-tracker.com/task-list),
[ScapeLeagues](https://scapeleagues.com/rs3/equilibrium/tasks),
[The Codex](https://www.thecodexrs.com/leagues) — are all sortable, filterable *lists*. None
recommend anything.

This app answers one question: **what should I do next?**

Scope: personal tool for 3 named players. Not a public product.

## Objective

Rank the tasks the player **can complete right now** — current levels, unlocked regions, not already
done — by value. Explicitly *not* a full multi-objective league planner.

## Background research

Findings below are verified. Implementation should not re-derive them.

### Task data

Source: `https://runescape.wiki/w/Equilibrium_League/Tasks?action=raw` (~219 KB, 1,248 lines).

Every task is a uniform single-line template call:

```
{{League2TaskRow|<name>|<description>|s={{Skillreq|Slayer|25}}|other=A [[mirror shield]]|tier=easy|region=Fremennik|blessingTask=yes|id=359}}
```

| Param | Meaning |
|---|---|
| `1` (positional) | Short task name |
| `2` (positional) | Full description, contains wiki markup |
| `s` | Skill requirements — zero or more `{{Skillreq\|Skill\|Level}}`; may instead be italic prose such as `''See quest page''` |
| `other` | Item / prerequisite requirements, free text with wiki links |
| `tier` | `easy` \| `medium` \| `hard` \| `elite` \| `master` |
| `region` | One of 12 (see below) |
| `blessingTask` | `yes` when present; absent otherwise |
| `id` | Stable numeric id — **this is the WikiSync join key** |

Verified counts (all 1,152 parsed):

| Tier | Tasks | Points each | Total points |
|---|---|---|---|
| Easy | 243 | 10 | 2,430 |
| Medium | 289 | 30 | 8,670 |
| Hard | 276 | 80 | 22,080 |
| Elite | 307 | 200 | 61,400 |
| Master | 37 | 400 | 14,800 |
| **All** | **1,152** | | **109,380** |

By region: Global 392 (34,950 pts), Misthalin 141, Desert 73, Wilderness 65, Asgarnia 65,
Tirannwn 64, Morytania 64, Kandarin 63, Fremennik 61, Anachronia 57, Karamja 57, Havenhythe 50.

Other verified totals: 624 tasks carry skill requirements, 55 are blessing tasks, 7 are quest-gated
(`''See quest page''`).

Skill requirements include two **pseudo-skills** that are not real skills and must be special-cased:
`Total level` (values 500 / 1000 / 2000 / 3510) and `Combat` (value 152).

### League mechanics

Two independent currencies, and the tension between them is the core of the product:

- **Region unlocks run on task _count_**: 50 / 175 / 300 / 450. An easy task counts exactly as much
  as a master task.
- **Relics and trophies run on _points_**: relics at 10 / 750 / 1,750 / 3,500 / 6,000 / 12,000 /
  20,000 (one relic per tier); trophies at 2,000 / 4,000 / 10,000 / 17,000 / 25,000 / 35,000 /
  48,000.

Players start with Misthalin + Havenhythe, get Karamja at 50 tasks, then one free region choice each
at 175 / 300 / 450 — six regions plus Global.

Global (392) plus the three guaranteed regions Misthalin (141), Havenhythe (50) and Karamja (57)
means 640 tasks are always reachable. The player then picks 3 of the remaining 8 regions, leaving 5
unreachable: **309–331 tasks, or 27–29% of the board**, depending on which are chosen. Those 8
regions are tightly clustered in size (57–73 tasks), so region choice should be driven by the
player's levels and content preference, not by task count.

### WikiSync

Endpoint (found in `MediaWiki:Gadget-questchecker-core.js` on the wiki):

```
https://sync.runescape.wiki/runescape/player/{rsn}/LEAGUE_2
```

Response shape, confirmed from the gadget's own parsing:

```js
self.addSkillIcons(msg.levels);        // { "Attack": 50, "Slayer": 25, ... }
self.addLeagueTasks(msg.league_tasks); // [482, 483, 1200, ...] flat array of task ids
```

`league_tasks` ids match `data-taskid`, which comes directly from the `id=` param above. `msg.quests`
exists in the gadget but is commented out — the RS3 client does not currently send quest data.

Verified behaviours:

- Un-synced or unknown account → HTTP 403 with body `{"code":"NO_USER_DATA","error":"No user data found."}`
- **No `Access-Control-Allow-Origin` header** on the 403 response, including when `Origin:
  https://runescape.wiki` is sent. Whether a 200 carries one is unverified.
- WikiSync only transmits on Leagues worlds; it is enabled in-game via Settings → search "Wiki" →
  tick "Send my progression data to RuneScape Wiki".

### Constraint accepted by the project owner

[RuneScape:WikiSync](https://runescape.wiki/w/RuneScape:WikiSync) states: "Please do not use the
WikiSync API in your own projects," and that the wiki is "actively taking steps to limit the usage of
our API outside of our own websites."

The owner has decided to proceed, on the grounds that three accounts at low frequency is negligible
load and the data is their own opted-in public data. The design mitigates rather than ignores this:
build-time task parsing (zero runtime wiki traffic), proxy-side caching, an honest User-Agent, and
**mandatory graceful degradation to manual entry** if access is ever withdrawn.

### Dead ends, recorded so they are not retried

- **RuneMetrics** (`apps.runescape.com/runemetrics/profile/profile`): returns
  `{"error":"PROFILE_PRIVATE"}` for most accounts, sends no CORS header, and serves *main-game* data
  rather than the league save. Not usable for league levels.
- The wiki does host a working CORS proxy at `https://runescape.wiki/cors/m=runemetrics/...`
  (verified 200 with `Access-Control-Allow-Origin: *`), but it only fronts RuneMetrics, so it
  inherits the same problems.

## Architecture

Three components.

### 1. Parser — build time

A Node script in the repo. Fetches the raw wikitext, parses it, writes `tasks.json`, which is
committed. Run manually, or on a weekly GitHub Action.

Build-time parsing is a deliberate choice: the app makes **zero wiki requests at runtime**, so the
only live traffic is three accounts hitting the proxy. This addresses the load concern structurally
instead of by promising restraint. It also means the app still works if the wiki is unreachable.

Output record:

```json
{ "id": 359, "name": "Defeat a cockatrice in the Fremennik Province.",
  "tier": "easy", "points": 10, "region": "Fremennik", "blessing": true,
  "skills": [{ "skill": "Slayer", "level": 25 }],
  "items": ["mirror shield"] }
```

**Parsing gotcha — pipes nest.** `[[Spine (Anachronia Agility Course)|spine]]` and
`{{Skillreq|Agility|5}}` both contain `|`, so a naive `split('|')` corrupts rows. The splitter must
track `[[ ]]` and `{{ }}` depth and only split at depth zero.

### 2. Proxy — Cloudflare Worker

Roughly 40 lines. `GET /player/:rsn` → fetch WikiSync → attach CORS headers → return. Caches
responses for 5 minutes via the Worker Cache API. Sends a descriptive User-Agent with contact
details. Passes `NO_USER_DATA` through intact so the frontend can render the specific message.

Needed because `sync.runescape.wiki` sends no CORS headers. It is cheap insurance even if a 200
turns out to carry them.

### 3. App — static, GitHub Pages

Loads `tasks.json`, fetches player state through the proxy, computes ranking client-side, renders.
No backend, no accounts, no database. Player state cached in `localStorage`.

## Ranking

### Hard filters — deterministic

A task is a candidate only if all hold:

1. Its `id` is absent from `league_tasks`
2. Its `region` is Global or an unlocked region
3. Every entry in `skills` is met by the player's levels, with `Total level` and `Combat` resolved as
   pseudo-skills

These come straight from the data and are trustworthy. The hard assertion in §Testing covers them.

### Score — heuristic, and presented as such

```
score  = points / effort
effort = base(tier) × requirementStretch × itemPenalty
base   = easy 1 · medium 2.5 · hard 6 · elite 15 · master 40
```

- `requirementStretch` lowers effort as the player overshoots a requirement — needing 70 Slayer at 99
  is easier than at exactly 70.
- `itemPenalty` raises effort when `other` is non-empty, since something must be gathered or bought.

Because points scale 1 / 3 / 8 / 20 / 40 and `base` roughly tracks that, raw points-per-effort is
close to flat — **the modifiers are what actually sort the list**.

These weights are estimates, not measured data. They must therefore be **visible and editable in the
UI**, and every ranked task must offer a "why is this ranked here?" breakdown of its score. The tool
should not present invented weights as though they were optimal.

### Mode toggles

The right objective shifts across the league, so three user-controlled modes adjust weighting:

- **Region push** — when approaching 50 / 175 / 300 / 450, boost cheap tasks, since an easy task
  advances a region unlock exactly as much as a master
- **Trophy push** — when approaching a points threshold, boost raw points
- **Blessing hunt** — boost the 55 blessing tasks

### "Almost there" panel

A second panel listing tasks blocked by **≤3 levels in a single skill**, grouped by skill:

> Slayer 71 → 73 unlocks 4 tasks worth 340 points

This turns the app from a filter into a planner. No existing tool does it.

## Open questions

Both are cheap to resolve against a real synced account during implementation.

1. **Are region unlocks in the WikiSync payload?** The gadget reads only `levels` and `league_tasks`,
   and keeps regions separately in `localStorage` under `rsw-leagues-equilibrium` (defaulting to
   `global`, `misthalin`, `havenhythe`). Assume a **manual region picker** is required; remove it if
   the live response proves otherwise.
2. **Does a 200 response carry CORS headers?** Only the 403 path was observable. The Worker is built
   either way.

## Error handling

| Condition | Behaviour |
|---|---|
| `NO_USER_DATA` | Explicit guidance: enable WikiSync in-game (Settings → search "Wiki" → tick "Send my progression data to RuneScape Wiki"), noting it only works on Leagues worlds |
| Proxy unreachable or rate-limited | Fall back to last-known state in `localStorage`, with a visible staleness marker |
| Access withdrawn by the wiki | Degrade to manual level entry and manual task ticking — this path is required, not optional |
| `tasks.json` fails to load | Hard error; the app is meaningless without it |

## Testing

- **Parser**: golden test against a committed wikitext fixture. Assert exactly 1,152 tasks, the tier
  counts in the table above, and spot-check known rows including id 359 (nested pipes, blessing flag,
  skill requirement, item requirement).
- **Ranking**: pure function, unit-tested against synthetic player states.
- **Filter correctness**: hard assertion that no completed, region-locked, or under-levelled task can
  ever reach the output list.
- **Pseudo-skills**: explicit cases for `Total level` and `Combat`.

## Out of scope

Accounts, cloud sync, cross-device state, friend comparison, public hosting, region-choice
optimisation (which three regions to pick), and effort data derived from other players' completion
rates.
