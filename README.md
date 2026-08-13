# Equilibrium League Task Tracker

Tells you which Equilibrium League task to do next: filtered to what your levels
and unlocked regions actually allow, then ranked by value per unit of effort.

## Setup

1. Open the site and enter your league skill levels.
2. Tick the regions you have unlocked.
3. Press **Done** on tasks as you complete them.

Your data stays in your browser. Use **Export** / **Import** to move it between
devices or share it.

**Combat** is entered alongside your skills but is your combat level, not a
skill — seven tasks are gated on it and cannot be reached without it.

## Why manual entry

The wiki's WikiSync API is the only place completed league task ids exist, and it
refuses third-party use:

> Please do not use WikiSync in your own projects.

Jagex's own hiscores do not help either — the main hiscores return your *main*
account rather than your league save, and the Leagues hiscores publish league
points only, with no skill levels and no task completions. So there is nothing to
sync from, and the app makes no network requests other than loading its own
`data/tasks.json`.

## Development

```bash
npm test              # run all unit tests
npm run build:tasks   # refresh data/tasks.json from the wiki
npx http-server -p 8080 .   # serve the app locally
```

Zero runtime dependencies and no build step. Modules in `src/` are plain ES
modules imported unchanged by both the browser and `node --test`.

The app must be served over HTTP, not opened as a `file://` URL — ES modules
and `fetch` do not work from the local filesystem.

`tools/build-tasks.mjs` is the only thing that talks to the wiki, and only when
you run it. It rewrites `data/tasks.json` only when the task data actually
changed. `.github/workflows/refresh-tasks.yml` runs it weekly and commits the
result automatically; if the wiki's task set changes shape (the parsed task
count no longer matches what the parser expects), the script refuses to write
and the workflow fails loudly instead of silently committing bad data.

## Ranking is a heuristic

The effort weights in `src/config.mjs` are estimates, not measured data. Every
ranked task shows a "Why this rank?" breakdown so you can judge it yourself.
