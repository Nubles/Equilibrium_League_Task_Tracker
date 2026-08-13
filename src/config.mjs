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
