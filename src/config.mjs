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
