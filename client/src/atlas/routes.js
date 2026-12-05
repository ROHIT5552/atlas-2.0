export const NAV_GROUPS = [
  {
    label: "Regulatory layer",
    pages: [
      {
        key: "overview",
        label: "Overview",
        title: "Regulatory overview",
        description:
          "Find applicable rules, trace official evidence and see what still needs review.",
      },
      {
        key: "workspace",
        label: "Applicability explorer",
        title: "Applicability explorer",
        description:
          "Select an exact regulatory context and preserve a versioned assessment.",
      },
      {
        key: "changes",
        label: "Changes & versions",
        title: "Changes and versions",
        description:
          "Inspect dated instrument references, publication activity and rule-set differences.",
      },
      {
        key: "coverage",
        label: "Coverage & gaps",
        title: "Coverage and gaps",
        description:
          "See what is published, what is missing and what needs review.",
      },
    ],
  },
  {
    label: "Library",
    pages: [
      {
        key: "brain-map",
        label: "Brain map",
        title: "Atlas brain map",
        description:
          "Explore how the library connects, inspect evidence and compare coverage across states.",
      },
      {
        key: "tariffs",
        label: "Tariffs & connections",
        title: "Tariffs and connections",
        description:
          "Find a tariff schedule and the consumer categories defined by it.",
      },
      {
        key: "tod",
        label: "Time of day (ToD)",
        title: "Time of day",
        description:
          "Browse tariff hours, surcharges and rebates by state and connection.",
      },
      {
        key: "incentives",
        label: "Incentives & subsidies",
        title: "Incentives, rebates and subsidies",
        description:
          "Find benefits by state, DISCOM and consumer eligibility, with official sources and coverage gaps.",
      },
      {
        key: "open-access",
        label: "Open access",
        title: "Open access",
        description:
          "Check state access rules, eligibility and the evidence behind them.",
      },
      {
        key: "settlement",
        label: "Energy settlement",
        title: "Energy settlement",
        description:
          "Combine state settlement clauses, resolve project-specific branches and trace the remaining gaps.",
      },
      {
        key: "losses",
        label: "Network losses",
        title: "Network losses",
        description:
          "Trace energy deductions across the networks used by your route.",
      },
      {
        key: "central-laws",
        label: "Acts & central rules",
        title: "Acts and central rules",
        description:
          "Browse the Electricity Act, amendments, central rules and CERC references.",
      },
      {
        key: "regulations",
        label: "State regulations",
        title: "State regulations and records",
        description:
          "Browse state and DISCOM records, with their source and review status.",
      },
    ],
  },
  {
    label: "Evidence & tools",
    pages: [
      {
        key: "scenarios",
        label: "Rule calculations",
        title: "Rule calculations",
        description:
          "Calculate from the selected package with explicit inputs and assumptions.",
      },
      {
        key: "review",
        label: "Evidence review",
        title: "Evidence review",
        description:
          "Register evidence, review applicability and publish approved packages.",
      },
    ],
  },
];

export const PAGES = NAV_GROUPS.flatMap((group) => group.pages);

const LIBRARY_GROUPS = [
  {
    key: "tariffs",
    title: "Tariffs & connections",
    tabs: [
      { key: "tariffs", label: "Tariff schedules" },
      { key: "tod", label: "Time of day" },
      { key: "incentives", label: "Incentives & subsidies" },
    ],
  },
  {
    key: "open-access",
    title: "Open access",
    tabs: [
      { key: "open-access", label: "Access rules" },
      { key: "settlement", label: "Energy settlement" },
      { key: "losses", label: "Network losses" },
    ],
  },
  {
    key: "regulations",
    title: "Regulations",
    tabs: [
      { key: "regulations", label: "State records" },
      { key: "central-laws", label: "Acts & central rules" },
    ],
  },
];

export function libraryGroupFor(page) {
  return LIBRARY_GROUPS.find((group) =>
    group.tabs.some((tab) => tab.key === page),
  );
}

export const PAGE_PARENTS = {
  scenarios: "workspace",
  review: "coverage",
  ...Object.fromEntries(
    LIBRARY_GROUPS.flatMap((group) =>
      group.tabs
        .filter((tab) => tab.key !== group.key)
        .map((tab) => [tab.key, group.key]),
    ),
  ),
};
export const LIBRARY_PAGES = NAV_GROUPS.find(
  (group) => group.label === "Library",
).pages.map((page) => page.key);

const PAGE_PATHS = {
  overview: "/",
  workspace: "/applicability",
  scenarios: "/applicability/calculations",
  changes: "/changes",
  coverage: "/coverage",
  review: "/coverage/evidence-review",
  "brain-map": "/library/brain-map",
  tariffs: "/library/tariffs",
  tod: "/library/tariffs/time-of-day",
  incentives: "/library/tariffs/incentives",
  "open-access": "/library/open-access",
  settlement: "/library/open-access/settlement",
  losses: "/library/open-access/network-losses",
  regulations: "/library/regulations",
  "central-laws": "/library/regulations/central-laws",
};

const PATH_PAGES = new Map(
  Object.entries(PAGE_PATHS).map(([page, pathname]) => [pathname, page]),
);

export function pagePath(page) {
  if (page === "library") return PAGE_PATHS.tariffs;
  return Object.hasOwn(PAGE_PATHS, page) ? PAGE_PATHS[page] : "/";
}

export function pageFromLocation(search, hash = "", pathname = "/") {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path !== "/") return PATH_PAGES.get(path) ?? "overview";

  const view = new URLSearchParams(search).get("view");
  if (view === "library") {
    const section = hash.slice(1);
    return LIBRARY_PAGES.includes(section) ? section : "tariffs";
  }
  return PAGES.some((page) => page.key === view) ? view : "overview";
}
