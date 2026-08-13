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
