/**
 * Where New session suggests to start, and why there (R908, R916).
 *
 * It used to take the machine on screen whatever its state: a full Loki Cloud
 * beside an idle laptop, a computer without the project's files, the first of
 * two laptops though it was off. The person still chooses; what is chosen for
 * them now has to be able to start. Pure, and used by the form itself, so a
 * change of project moves the suggestion with it.
 */
import { pickLaunchTool } from "./launch-registry";
import type { LaunchMachineId, LaunchMachineView, LaunchProjectView } from "./launch-options";

export type LaunchRecommendation = {
  machineId: LaunchMachineId | null;
  /** Which of the person's computers, when they have several. */
  computer: string | null;
  toolId: string;
  model: "auto";
  effort: "auto";
  project: string;
  /** Said when it is not the machine the person was looking at. */
  why: string | null;
};

/** Why this project cannot start on this machine, or null when it can. */
export function projectBlockedOn(
  project: Pick<LaunchProjectView, "onlyOn"> | null | undefined,
  machine: Pick<LaunchMachineView, "id">,
): string | null {
  if (!project?.onlyOn || project.onlyOn === machine.id) return null;
  return project.onlyOn === "cloud"
    ? "This project's files are only on Loki Cloud."
    : "This project's files are only on your computer.";
}

const ownStart = (m: LaunchMachineView) => m.tools.some((t) => t.startable && !t.lastResort);

export function recommendLaunch(input: {
  machines: readonly LaunchMachineView[];
  projects: readonly LaunchProjectView[];
  activeProject: string | null | undefined;
  preferredChannel: LaunchMachineId | null | undefined;
  engineOrder?: readonly string[];
}): LaunchRecommendation {
  const project =
    input.projects.find((p) => p.name.toLowerCase() === input.activeProject?.toLowerCase()) ??
    input.projects[0] ??
    null;
  const open = input.machines.filter((m) => !m.disabledReason && !projectBlockedOn(project, m));
  // The most telling fact first; a fact that is equal for both decides nothing.
  const facts = (m: LaunchMachineView) => [
    ownStart(m),
    // With one computer the report does not say which it is: it is that one.
    Boolean(project?.computer) &&
      (m.computer ?? project?.computer) === project?.computer &&
      m.id === "local",
    !m.wait,
    m.id === input.preferredChannel,
  ];
  const best = [...open].sort((a, b) => {
    const [x, y] = [facts(a), facts(b)];
    const at = x.findIndex((fact, i) => fact !== y[i]);
    return at < 0 ? 0 : Number(y[at]) - Number(x[at]);
  })[0];
  const looked = input.preferredChannel
    ? input.machines.find((m) => m.id === input.preferredChannel)
    : undefined;
  return {
    machineId: best?.id ?? null,
    computer: best?.computer ?? null,
    toolId: best ? pickLaunchTool(best.tools, null, input.engineOrder) : "",
    model: "auto",
    effort: "auto",
    project: project?.name ?? "",
    why: best && looked && best.id !== looked.id ? insteadOf(looked, best, project) : null,
  };
}

function insteadOf(
  looked: LaunchMachineView,
  best: LaunchMachineView,
  project: LaunchProjectView | null,
): string {
  const reason =
    projectBlockedOn(project, looked) ??
    (looked.disabledReason || !looked.online
      ? `${looked.name} is off.`
      : !ownStart(looked)
        ? `No AI tool on ${looked.name} can start now.`
        : project?.computer && best.id === "local"
          ? "This project's work is set to run there."
          : `A new session would wait on ${looked.name}.`);
  return `${best.name} is suggested. ${reason}`;
}
