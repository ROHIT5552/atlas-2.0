export const MAP_POSITIONS = {
  "central-laws": { side: "left", row: 0 },
  regulations: { side: "left", row: 1 },
  "open-access": { side: "left", row: 2 },
  settlement: { side: "left", row: 3 },
  tariffs: { side: "right", row: 0 },
  tod: { side: "right", row: 1 },
  incentives: { side: "right", row: 2 },
  losses: { side: "right", row: 3 },
};

export const COVERAGE_COLUMNS = [
  {
    key: "tariff_category_families",
    title: "Tariff families",
    topic: "tariffs",
    unit: "tariff families",
  },
  {
    key: "tod_profiles",
    title: "ToD profiles",
    topic: "tod",
    unit: "ToD profiles",
  },
  {
    key: "benefit_references",
    title: "Benefits",
    topic: "incentives",
    unit: "benefit references",
  },
  {
    key: "settlement_provisions",
    title: "Access / settlement",
    topic: "settlement",
    unit: "access and settlement references",
  },
  {
    key: "numeric_loss_rates",
    title: "Loss schedules",
    topic: "losses",
    unit: "numeric loss schedules",
  },
  {
    key: "active_published_packages",
    title: "Published contexts",
    topic: "coverage",
    unit: "active published packages",
  },
];

export function coverageCell(row, column) {
  const value = row[column.key];
  if (column.key === "numeric_loss_rates" && typeof value !== "number")
    return { count: null, status: "missing", text: "Not extracted" };
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    return { count: null, status: "missing", text: "Not recorded" };
  return {
    count: value,
    status:
      value === 0
        ? "missing"
        : column.key === "active_published_packages"
          ? "published"
          : "reference",
    text:
      value === 0
        ? column.key === "active_published_packages"
          ? "No published package"
          : "Not extracted"
        : `${value} ${column.unit}`,
  };
}

export function coverageSummary(rows) {
  return COVERAGE_COLUMNS.map((column) => ({
    ...column,
    jurisdictions: rows.filter(
      (row) => coverageCell(row, column).status !== "missing",
    ).length,
    total: rows.length,
  }));
}

export function matchingTopics(nodes, search) {
  const q = search.trim().toLowerCase();
  return nodes
    .filter(
      (node) =>
        !q ||
        `${node.title} ${node.summary} ${node.scope}`.toLowerCase().includes(q),
    )
    .map((node) => node.id);
}

export function mapEdgePath(edge) {
  const center = (id, other) => {
    if (id === "selection") return [other.side === "left" ? 425 : 575, 260];
    const p = MAP_POSITIONS[id];
    if (!p) return null;
    return [p.side === "left" ? 300 : 700, 65 + p.row * 130];
  };
  const a = center(edge.source, MAP_POSITIONS[edge.target] || { side: "left" });
  const b = center(
    edge.target,
    MAP_POSITIONS[edge.source] || { side: "right" },
  );
  if (!a || !b) return "";
  if (a[0] === b[0]) {
    const bend = a[0] === 300 ? 340 : 660;
    return `M ${a[0]} ${a[1]} C ${bend} ${a[1]}, ${bend} ${b[1]}, ${b[0]} ${b[1]}`;
  }
  const mid = (a[0] + b[0]) / 2;
  return `M ${a[0]} ${a[1]} C ${mid} ${a[1]}, ${mid} ${b[1]}, ${b[0]} ${b[1]}`;
}
