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
    $('task-list').innerHTML =
      '<li>No available tasks. Add your levels above, or unlock more regions.</li>';
    return;
  }

  for (const t of ranked) {
    const li = document.createElement('li');
    const done = document.createElement('button');
    done.type = 'button';
    done.textContent = 'Done';
    done.addEventListener('click', () => commit(toggleTask(state, t.id)));

    const body = document.createElement('div');
    body.innerHTML =
      `<div class="task-name">${t.name}</div>` +
      `<div class="task-meta">${t.tier} &middot; ${t.points} pts &middot; ${t.region}` +
      `${t.blessing ? ' &middot; blessing' : ''}` +
      `${t.hasOther ? ` &middot; needs: ${t.otherText}` : ''}</div>` +
      '<details class="task-why"><summary>Why this rank?</summary><ul>' +
      t.breakdown.map((b) => `<li>${b}</li>`).join('') + '</ul></details>';

    li.append(body, done);
    $('task-list').append(li);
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

  $('export').addEventListener('click', async () => {
    await navigator.clipboard.writeText(exportState(state));
    setStatus('Copied your data to the clipboard.');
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
  const res = await fetch('data/tasks.json');
  tasks = (await res.json()).tasks;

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
