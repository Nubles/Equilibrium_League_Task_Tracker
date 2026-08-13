import { writeFileSync, mkdirSync } from 'node:fs';
import { parseTasks } from '../src/parse-tasks.mjs';

const SOURCE = 'https://runescape.wiki/w/Equilibrium_League/Tasks?action=raw';
const UA = 'EquilibriumLeagueTaskTracker/1.0 (personal tool, 3 users; +https://github.com/Nubles/Equilibrium_League_Task_Tracker)';
const EXPECTED_TASKS = 1152;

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

mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
writeFileSync(
  new URL('../data/tasks.json', import.meta.url),
  JSON.stringify({ generatedAt: new Date().toISOString(), source: SOURCE, tasks }, null, 2),
);

console.log(`Wrote ${tasks.length} tasks to data/tasks.json`);
