/**
 * How to put Loki on a home screen, for the device a person holds (redesign
 * PRD 2.6 and R6). Pure: the caller says what the device is, this says the
 * steps. On an iPhone it also says the one thing people cannot guess:
 * notifications only work from the installed app.
 */
export type InstallDevice = "iphone" | "android" | "computer";

export type InstallHelp = {
  /** Loki already runs as an installed app on this device. */
  installed: boolean;
  title: string;
  /** In order; empty when there is nothing to do. */
  steps: string[];
  /** One line under the steps, or null. */
  note: string | null;
};

export function installDeviceOf(userAgent: string): InstallDevice {
  if (/iPad|iPhone|iPod/.test(userAgent)) return "iphone";
  if (/Android/.test(userAgent)) return "android";
  return "computer";
}

export function installHelpFor(input: { device: InstallDevice; standalone: boolean }): InstallHelp {
  if (input.standalone) {
    return {
      installed: true,
      title: "Loki is installed on this device",
      steps: [],
      note: "It opens on Loki, like an app. Turn notifications on below if you want them here.",
    };
  }
  if (input.device === "iphone") {
    return {
      installed: false,
      title: "Put Loki on your home screen",
      steps: [
        "Open Loki in Safari.",
        "Tap the Share button.",
        "Choose “Add to Home Screen”, then “Add”.",
        "Open Loki from the new icon.",
      ],
      note: "On an iPhone, notifications only work from the icon on your home screen, not from Safari.",
    };
  }
  if (input.device === "android") {
    return {
      installed: false,
      title: "Put Loki on your home screen",
      steps: [
        "Open Loki in Chrome.",
        "Tap the menu, the three dots at the top.",
        "Choose “Add to Home screen” or “Install app”.",
      ],
      note: null,
    };
  }
  return {
    installed: false,
    title: "Install Loki on this computer",
    steps: [
      "In Chrome or Edge, press the install icon at the end of the address bar.",
      "Or open the browser's menu and choose “Install Loki”.",
    ],
    note: "To let Loki work on this computer's own folders, install Loki Desktop instead.",
  };
}
