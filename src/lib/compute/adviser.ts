/**
 * Where one project's checks and builds should run, and what slows it down
 * (PRD compute-continuity R926, R927, R935). One recommended place, the others
 * under it, each with its price, where it is, who can see the work, what is
 * worse about it, and one press that leads to the exact page. Nothing here
 * buys or creates anything.
 *
 * Open code is told about the free machines of its code host. Closed code is
 * told what each way costs. A price comes from the price list, with its day;
 * what is not known is said, never guessed. Pure.
 */
import type { Report } from "@/lib/analyzer/model";
import { formatEur, formatPriceDate, type HetznerCloudPrice } from "./price-list";

export type RunPlaceId = "github" | "own" | "rent" | "borrow";

export type RunPlace = {
  id: RunPlaceId;
  title: string;
  price: string;
  where: string;
  whoSees: string;
  downside: string;
  free: boolean;
  /** The person knows, or picks, the country it is in. */
  placeChosen: boolean;
  /** Not one of the large American cloud companies. */
  independent: boolean;
  /** Null: there is nothing to press yet, and the title says so. */
  action: { label: string; href: string; external?: boolean } | null;
};

export type ProjectAdvice = {
  /** What holds this project back most, in one sentence, with the fix. */
  bottleneck: string;
  fix: string;
  best: RunPlace;
  others: RunPlace[];
};

export type PlaceFilter = "all" | "free" | "placeChosen" | "independent";

export function adviseProject(input: {
  project: { id: string; repo: string };
  report: Pick<Report, "isPrivate" | "findings" | "numbers">;
  /** The account's own computers and servers. */
  computers: ReadonlyArray<{ name: string; online: boolean }>;
  /** Servers that can be rented now, and the day the prices were read. */
  servers: readonly HetznerCloudPrice[];
  pricesReadAt: string;
}): ProjectAdvice {
  const { project, report } = input;
  const open = report.isPrivate === false;
  const settings = `/projects/${project.id}#settings`;
  const up = input.computers.find((c) => c.online) ?? input.computers[0];

  const github: RunPlace = {
    id: "github",
    title: "GitHub's machines",
    price: open
      ? "Free, because this code is open."
      : report.isPrivate
        ? "Free up to your GitHub plan's minutes, then GitHub charges for each minute."
        : "Free for open code. Loki could not read whether this project is open.",
    where: "United States and Europe; GitHub chooses.",
    whoSees: open ? "Everybody: the code and the results are public." : "You and GitHub.",
    downside: "It cannot reach your own computer, and a busy hour means waiting.",
    free: open,
    placeChosen: false,
    independent: false,
    action: {
      label: "See its runs",
      href: `https://github.com/${project.repo}/actions`,
      external: true,
    },
  };
  const own: RunPlace = up
    ? {
        id: "own",
        title: up.name,
        price: "Free. It is yours already.",
        where: "Where the machine is.",
        whoSees: "Only you.",
        downside: up.online
          ? "It is slower for everything else while a check runs, and nothing runs while it is off."
          : "It is off now, and nothing runs until it is on.",
        free: true,
        placeChosen: true,
        independent: true,
        action: { label: "Choose it for this project", href: settings },
      }
    : {
        id: "own",
        title: "A computer you own",
        price: "Free. You have it already.",
        where: "Where the machine is.",
        whoSees: "Only you.",
        downside: "It has to be on, and it is slower for you while a check runs.",
        free: true,
        placeChosen: true,
        independent: true,
        action: { label: "Connect it", href: "/download" },
      };
  const server = [...input.servers]
    // Enough for a build (config/job-needs), and to be had now.
    .filter((s) => !s.listed_not_available && s.cores >= 4 && s.ram_gb >= 8)
    .sort((a, b) => a.month_eur_from - b.month_eur_from)[0];
  const rent: RunPlace | null = server
    ? {
        id: "rent",
        title: `A rented server: ${server.provider} ${server.name}, ${server.cores} cores, ${server.ram_gb} GB`,
        price: `From ${formatEur(server.month_eur_from)} a month, ${server.vat}. Read ${formatPriceDate(input.pricesReadAt)}.`,
        where: "Germany or Finland, if you choose one of those places.",
        whoSees: "You. The company runs the machine.",
        downside: "You pay for it also while nothing runs.",
        free: false,
        placeChosen: true,
        independent: true,
        action: { label: `Open ${server.provider}`, href: server.url, external: true },
      }
    : null;
  const borrow: RunPlace = {
    id: "borrow",
    title: "Somebody else's idle machine (not open yet)",
    price: "Not set yet.",
    where: "Where its owner is.",
    whoSees: "Its owner could see the work until sealed rooms exist.",
    downside: "Not for code that has to stay private.",
    free: false,
    placeChosen: false,
    independent: true,
    action: null,
  };

  // Open code: the free machines first. Closed code: its own machine when there
  // is one, else the plan's minutes, which nobody has to set up.
  const order = open
    ? [github, own, rent, borrow]
    : up
      ? [own, github, rent, borrow]
      : [github, own, rent, borrow];
  const [best, ...others] = order.filter((p): p is RunPlace => p !== null);
  return { ...bottleneckOf(report, best!), best: best!, others };
}

/** The finding that cost most; a wait for a machine is answered by the best place. */
function bottleneckOf(
  report: Pick<Report, "findings" | "numbers">,
  best: RunPlace,
): Pick<ProjectAdvice, "bottleneck" | "fix"> {
  const queue = report.findings.find((f) => f.id === "queue");
  const costly = report.findings
    .filter((f) => f.lostSeconds !== null && f.lostSeconds > 0)
    .sort((a, b) => b.lostSeconds! - a.lostSeconds!)[0];
  if (costly) return { bottleneck: costly.headline, fix: costly.fix };
  if (queue)
    return {
      bottleneck: queue.headline,
      fix: `${best.title}: ${best.price.charAt(0).toLowerCase()}${best.price.slice(1)}`,
    };
  return {
    bottleneck: "Nothing held this project back in the last seven days.",
    fix: "Leave it as it is.",
  };
}
