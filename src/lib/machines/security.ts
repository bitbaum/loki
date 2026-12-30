/**
 * Machine security posture: pure types, sanitization, and truthful assessment
 * from concrete facts reported by Loki Desktop or the Tlonix/server Loki agent.
 *
 * Never invents scores or guesses unread checks: an unread check is simply
 * omitted rather than marked good or bad.
 */

export type FirewallState = "on" | "off";
export type AgentSafetyLevel = "locked" | "protected" | "open" | "sandbox";
export type ToggleState = "on" | "off";

export type MachineSecurityPosture = {
  readAt: number;
  diskEncrypted?: boolean;
  firewall?: FirewallState;
  agentSafety?: AgentSafetyLevel;
  desktopSandbox?: ToggleState;
  sshPasswordAuth?: ToggleState;
};

export type SecurityCheckStatus = "good" | "warn" | "info";

export type SecurityCheck = {
  id: string;
  label: string;
  status: SecurityCheckStatus;
  detail: string;
  fix?: string;
};

export type MachineSecurityAssessment = {
  summary: string;
  goodCount: number;
  warnCount: number;
  checks: SecurityCheck[];
};

const SAFETY_LEVELS: readonly AgentSafetyLevel[] = ["locked", "protected", "open", "sandbox"];

export function sanitizeSecurityPosture(raw: unknown): MachineSecurityPosture | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const readAt =
    typeof r.readAt === "number" && Number.isFinite(r.readAt) && r.readAt > 0
      ? Math.round(r.readAt)
      : Date.now();
  const out: MachineSecurityPosture = { readAt };
  if (typeof r.diskEncrypted === "boolean") out.diskEncrypted = r.diskEncrypted;
  if (r.firewall === "on" || r.firewall === "off") out.firewall = r.firewall;
  if (
    typeof r.agentSafety === "string" &&
    SAFETY_LEVELS.includes(r.agentSafety as AgentSafetyLevel)
  ) {
    out.agentSafety = r.agentSafety as AgentSafetyLevel;
  }
  if (r.desktopSandbox === "on" || r.desktopSandbox === "off") {
    out.desktopSandbox = r.desktopSandbox;
  }
  if (r.sshPasswordAuth === "on" || r.sshPasswordAuth === "off") {
    out.sshPasswordAuth = r.sshPasswordAuth;
  }
  const hasSignal =
    out.diskEncrypted !== undefined ||
    out.firewall !== undefined ||
    out.agentSafety !== undefined ||
    out.desktopSandbox !== undefined ||
    out.sshPasswordAuth !== undefined;
  return hasSignal ? out : undefined;
}

export function assessMachineSecurity(input: {
  posture: MachineSecurityPosture | null | undefined;
  desktop: { version: string; latest: string; behind: boolean } | null;
  osName: string | null;
  osUpdate: { ready: true; builtAt: string | null; changeCount: number } | null;
  server: boolean;
}): MachineSecurityAssessment | null {
  const checks: SecurityCheck[] = [];
  const { posture, desktop, osName, osUpdate, server } = input;

  if (desktop) {
    const tlonix = Boolean(osName && /^tlonix\b/i.test(osName.trim()));
    const label = tlonix ? "Loki agent" : "Loki Desktop";
    if (desktop.behind) {
      checks.push({
        id: "desktop-version",
        label,
        status: "warn",
        detail: `Running ${desktop.version} (${desktop.latest} is out)`,
        fix: tlonix
          ? "Update it with tlonix update."
          : `Update to ${desktop.latest} for the latest fixes and capabilities.`,
      });
    } else {
      checks.push({
        id: "desktop-version",
        label,
        status: "good",
        detail: `Up to date (${desktop.version})`,
      });
    }
  } else if (!server) {
    checks.push({
      id: "desktop-version",
      label: "Loki Desktop",
      status: "info",
      detail: "Not installed (connected via background agent)",
      fix: "Install Loki Desktop for automatic updates and direct local controls.",
    });
  }

  if (osUpdate?.ready) {
    const label = osName ?? "Tlonix";
    checks.push({
      id: "os-update",
      label: `${label} update`,
      status: "warn",
      detail:
        osUpdate.changeCount > 0
          ? `Newer build ready (${osUpdate.changeCount} package updates)`
          : "Newer system build ready to apply",
      fix: "Restart this machine or run tlonix update to switch to the newer build.",
    });
  }

  if (posture?.diskEncrypted !== undefined) {
    checks.push(
      posture.diskEncrypted
        ? {
            id: "disk-encryption",
            label: "Disk encryption",
            status: "good",
            detail: "Encrypted storage detected",
          }
        : {
            id: "disk-encryption",
            label: "Disk encryption",
            status: "warn",
            detail: "No encrypted volume detected",
            fix: "Enable full-disk encryption (LUKS on Linux, FileVault on macOS). Tlonix enables LUKS by default.",
          },
    );
  }

  if (posture?.firewall) {
    checks.push(
      posture.firewall === "on"
        ? {
            id: "firewall",
            label: "Firewall",
            status: "good",
            detail: "System firewall is active",
          }
        : {
            id: "firewall",
            label: "Firewall",
            status: "warn",
            detail: "No active firewall service detected",
            fix: "Enable the system firewall (ufw, nftables, firewalld, or macOS Application Firewall).",
          },
    );
  }

  if (posture?.agentSafety) {
    if (posture.agentSafety === "open") {
      checks.push({
        id: "agent-safety",
        label: "Agent isolation",
        status: "warn",
        detail: "Open — coding tools can reach your whole home folder",
        fix: "Tighten with: tlonix safety set protected",
      });
    } else {
      const labelMap: Record<Exclude<AgentSafetyLevel, "open">, string> = {
        locked: "Locked — coding tools can only reach approved folders",
        protected: "Protected — coding tools are blocked from keys and private files",
        sandbox: "Sandboxed — jobs run in isolated containers",
      };
      checks.push({
        id: "agent-safety",
        label: "Agent isolation",
        status: "good",
        detail: labelMap[posture.agentSafety],
      });
    }
  }

  if (posture?.desktopSandbox) {
    checks.push(
      posture.desktopSandbox === "on"
        ? {
            id: "desktop-sandbox",
            label: "App sandbox",
            status: "good",
            detail: "Chromium renderer sandbox is active",
          }
        : {
            id: "desktop-sandbox",
            label: "App sandbox",
            status: "warn",
            detail: "Loki Desktop is running without the Chromium sandbox",
            fix: "Install the signed .deb package or enable unprivileged user namespaces.",
          },
    );
  }

  if (posture?.sshPasswordAuth) {
    checks.push(
      posture.sshPasswordAuth === "off"
        ? {
            id: "ssh-auth",
            label: "SSH login",
            status: "good",
            detail: "Password login disabled (keys only)",
          }
        : {
            id: "ssh-auth",
            label: "SSH login",
            status: "warn",
            detail: "SSH password login is enabled",
            fix: "Set PasswordAuthentication no in /etc/ssh/sshd_config and use SSH keys only.",
          },
    );
  }

  if (checks.length === 0) return null;

  const goodCount = checks.filter((c) => c.status === "good").length;
  const warnCount = checks.filter((c) => c.status === "warn").length;
  const summary =
    warnCount === 0
      ? `${goodCount} of ${checks.length} checks good`
      : `${warnCount} ${warnCount === 1 ? "item needs" : "items need"} attention · ${goodCount} good`;

  return { summary, goodCount, warnCount, checks };
}
