import { DEFAULT_MACHINE_NAMES, machineNameFor, type MachineNames } from "@/lib/machine-name";
import type { TerminalSource } from "@/config/terminal-modes";
import type { BuilderPresenceSnapshot } from "@/hooks/use-builder-presence";
import type { ComponentProps } from "react";
import type { TerminalContext } from "@/app/api/terminal/context/route";
import type { BuilderChannel } from "@/lib/event-stream-types";
import type { TerminalLaunch } from "./TerminalLaunch";
import { noteStartedSession } from "./started-session";

/**
 * What every start-a-session form on the page gets — the desktop strip's "+",
 * the phone's "+" sheet: the projects and agents, and the sessions already
 * open, so a project that has one gets a second beside it instead of a
 * replacement; plus where to go once the new session exists.
 */
export function sessionLaunchProps(args: {
  context: TerminalContext | null | undefined;
  agents: { id: string; label: string }[];
  activeProject: string | null;
  pinChannel?: boolean;
  channel: BuilderChannel;
  openTabs: string[];
  /** Stopped or ended lanes of this account, so a new session never reuses
   *  their `project~id8` name. */
  reservedTabs?: string[];
  /** The session on screen, if any: "New session" from inside it is a
   *  request for something else, not a copy of it. */
  currentTab?: string | null;
  select: (tab: string) => void;
  onStarted: (tab: string, commandId?: string) => void;
  /** Where it runs, chosen in the form. */
  where?: ComponentProps<typeof TerminalLaunch>["where"];
}): ComponentProps<typeof TerminalLaunch> | null {
  const { context } = args;
  if (!context) return null;
  return {
    projects: context.launchable,
    agents: args.agents,
    defaultAgent: context.agents.defaultAgent,
    activeProject: args.activeProject,
    channel: args.channel,
    pinChannel: args.pinChannel,
    openTabs: args.openTabs,
    reservedTabs: args.reservedTabs ?? args.openTabs,
    currentTab: args.currentTab ?? null,
    onStarted: (tab, commandId) => {
      noteStartedSession(tab);
      args.onStarted(tab, commandId);
    },
    onOpenSession: (tab) => {
      noteStartedSession(null);
      args.select(tab);
    },
    where: args.where ?? null,
  };
}

/** Loki Cloud or the person's computer, for the new-session form; why not, when not. */
export function launchWhere(
  sources: readonly TerminalSource[],
  source: TerminalSource,
  onChange: (source: TerminalSource) => void,
  presence: Pick<BuilderPresenceSnapshot, "builderPresence" | "cloudBuilderAllowed">,
  names: MachineNames = DEFAULT_MACHINE_NAMES,
): NonNullable<ComponentProps<typeof TerminalLaunch>["where"]> {
  const options = sources
    .filter((s) => s === "cloud" || s === "machine")
    .map((s) => ({
      id: s,
      label: machineNameFor(names, s),
      disabledReason:
        s === "cloud" && presence.cloudBuilderAllowed === false
          ? "The cloud is for invited accounts during the beta."
          : s === "machine" && presence.builderPresence?.local === false
            ? "Loki Desktop is not open on your computer."
            : null,
    }));
  return { value: source, options, onChange: (id) => onChange(id as TerminalSource) };
}
