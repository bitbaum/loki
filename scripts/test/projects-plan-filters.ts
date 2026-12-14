// Missions is folded into Projects (redesign PRD section 4). Its two lenses,
// "Needs a plan" and "Reported done", are filters on the Projects list now,
// and they must pick the SAME projects Missions did.
import assert from "node:assert/strict";
import type { ProjectGridRow } from "../../src/components/projects/project-grid-row";
import { filterMissionBoard } from "../../src/lib/missions/mission-board";
import { missionFromProject } from "../../src/lib/missions/project-mission";
import {
  computeProjectsPageStats,
  filterProjects,
  projectPlanState,
  type ProjectPlanState,
} from "../../src/lib/projects-page-stats";

const goal = (id: string, progress: number, status = "active") => ({
  id,
  title: `Goal ${id}`,
  status,
  progress,
});
const cases = [
  { id: "p-none", name: "No objective", mission: null, goals: [] },
  { id: "p-objective-only", name: "Objective, no goals", mission: "Make it", goals: [] },
  { id: "p-moving", name: "In progress", mission: "Make it", goals: [goal("a", 40)] },
  { id: "p-done", name: "Reported done", mission: "Make it", goals: [goal("b", 100, "completed")] },
];
const missions = cases.map((c) => ({
  ...missionFromProject({
    projectId: c.id,
    name: c.name,
    mission: c.mission,
    nextStep: null,
    goals: c.goals,
  }),
  alert: null,
  lastDispatchAt: null,
}));

const planByProject: Record<string, ProjectPlanState> = {};
for (const m of missions) planByProject[m.projectId] = projectPlanState(m);

assert.deepEqual(planByProject, {
  "p-none": "needs-plan",
  "p-objective-only": "needs-plan",
  "p-moving": "planned",
  "p-done": "reported-done",
});

// The same projects Missions' own filters pick.
const ids = (list: readonly { projectId: string }[]) => list.map((m) => m.projectId).sort();
assert.deepEqual(
  Object.keys(planByProject)
    .filter((id) => planByProject[id] === "needs-plan")
    .sort(),
  ids(filterMissionBoard(missions, "", "unplanned")),
  "Needs a plan = Missions' 'Needs a plan'",
);
assert.deepEqual(
  Object.keys(planByProject)
    .filter((id) => planByProject[id] === "reported-done")
    .sort(),
  ids(filterMissionBoard(missions, "", "complete")),
  "Reported done = Missions' 'Reported done'",
);

// On the Projects list: counts and filters.
const rows: ProjectGridRow[] = cases.map((c) => ({
  id: c.id,
  name: c.name,
  description: null,
  attrs: {},
}));
const facts = { planByProject };
const stats = computeProjectsPageStats(rows, facts);
assert.equal(stats.needsPlan, 2);
assert.equal(stats.reportedDone, 1);
assert.deepEqual(
  filterProjects(rows, "", "needs-plan", undefined, "az", facts).map((p) => p.id),
  ["p-none", "p-objective-only"],
);
assert.deepEqual(
  filterProjects(rows, "", "reported-done", undefined, "az", facts).map((p) => p.id),
  ["p-done"],
);
// Without the facts (a caller that did not read goals) nothing is claimed.
assert.equal(computeProjectsPageStats(rows).needsPlan, 0);
assert.deepEqual(filterProjects(rows, "", "needs-plan"), []);
// The other filters and "all" are untouched.
assert.equal(filterProjects(rows, "", null, undefined, "az", facts).length, 4);

console.log("projects-plan-filters: ok");
