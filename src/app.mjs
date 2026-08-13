import { rankTasks } from './ranking.mjs';
import { almostThere } from './almost-there.mjs';
import { summariseProgress } from './progress.mjs';
import { DEFAULT_WEIGHTS } from './config.mjs';
import {
  ENTERABLE, MIN_LEVEL, MAX_LEVEL, ALWAYS_UNLOCKED,
  loadState, saveState, setLevel, toggleTask, setRegions,
  parseTaskIds, exportState, parseState,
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
  // saveState can throw in exactly the situations loadState already guards
  // against (blocked site storage, quota exceeded) - setItem and getItem fail
  // the same way. Left unguarded here, the exception would escape the event
  // handler that called commit(), skipping render() and leaving the page
  // looking dead: no re-render, no message, no response to further clicks.
  try {
    saveState(localStorage, state);
  } catch {
    render();
    setStatus('Could not save to this browser\'s storage. Your changes will be lost on reload.', 'error');
    return;
  }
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
    const li = document.createElement('li');
    li.textContent = 'No available tasks. Add your levels above, or unlock more regions.';
    $('task-list').append(li);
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
    const raw = $('paste-ids').value;
    // parseTaskIds splits on any non-digit run, so pasted exported JSON (e.g.
    // a Slayer level of 99 next to a real task id 482) gets harvested as task
    // ids too. This box sits directly under a hint about moving data between
    // devices, inviting exactly that paste - so refuse anything that looks
    // like JSON and point the user at the Import button instead.
    if (raw.includes('{')) {
      setStatus('That looks like exported data - use the Import button instead.', 'error');
      return;
    }
    const ids = parseTaskIds(raw);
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
      // parseState, not importState: importState is deliberately permissive
      // (loadState needs that to salvage corrupted localStorage) and accepts
      // any valid JSON, silently returning emptyState() for `{}`, `123`, or
      // an unrelated object. That would wipe every hand-entered level and
      // completion with a success message and no undo. parseState rejects
      // anything that isn't shaped like an exported state before this ever
      // reaches commit().
      commit(parseState(await navigator.clipboard.readText()));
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
    // Without this, the page still shows the "Your levels and regions" and
    // "Unlocked regions" headings above two empty divs, plus dead buttons and
    // a live-looking slider - renderSkills(), renderRegions() and wireBackup()
    // never ran because there is no task data for them to act on.
    document.getElementById('setup').hidden = true;
    document.getElementById('controls').hidden = true;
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
