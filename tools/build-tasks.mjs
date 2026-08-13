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
let unchanged = false;
if (existsSync(OUT)) {
  const current = JSON.parse(readFileSync(OUT, 'utf8'));
  unchanged = JSON.stringify(current.tasks) === JSON.stringify(tasks);
}

// The script ends naturally on both paths rather than calling process.exit(0)
// on the no-change branch: stdout to a pipe is asynchronous, and process.exit
// does not flush it, so the weekly GitHub Action's happy-path log could go
// missing entirely.
if (unchanged) {
  console.log(`No change: ${tasks.length} tasks already up to date.`);
} else {
  mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
  writeFileSync(
    OUT,
    JSON.stringify({ generatedAt: new Date().toISOString(), source: SOURCE, tasks }, null, 2),
  );

  console.log(`Wrote ${tasks.length} tasks to data/tasks.json`);
}
