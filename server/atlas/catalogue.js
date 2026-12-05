const { AtlasError } = require("./validation");
const { getReference } = require("./reference-context");
const { TABLES } = require("./store");

function createCatalogue(store) {
  const integer = (value, fallback, max) => {
    if (value === undefined) return fallback;
    if (
      typeof value !== "string" ||
      !/^\d+$/.test(value) ||
      Number(value) > max
    )
      throw new AtlasError(
        "Invalid pagination value",
        422,
        "invalid_pagination",
      );
    return Number(value);
  };
  const scalar = (value, name, max = 200) => {
    if (value === undefined) return "";
    if (typeof value !== "string" || value.length > max)
      throw new AtlasError(`${name} must be text of at most ${max} characters`);
    return value.trim();
  };
  return {
    page(kind, query = {}) {
      if (!TABLES.includes(kind))
        throw new AtlasError("Unknown record type", 404, "not_found");
      const limit = integer(query.limit, 25, 100),
        offset = integer(query.offset, 0, 100000);
      if (!limit)
        throw new AtlasError(
          "limit must be at least 1",
          422,
          "invalid_pagination",
        );
      const q = scalar(query.q, "Search").toLowerCase();
      const scope = Object.fromEntries(
        ["state_id", "discom_id", "review_status"].map((name) => [
          name,
          scalar(query[name], name, 150),
        ]),
      );
      if (store.isPostgres) {
        return store.cataloguePage(kind, { q, limit, offset, ...scope });
      }
      const filters = ["kind=?"],
        values = [kind];
      for (const [key, value] of Object.entries(scope)) {
        if (!value) continue;
        if (
          (kind === "states" && key === "state_id") ||
          (kind === "discoms" && key === "discom_id")
        ) {
          filters.push("id=?");
          values.push(value);
        } else {
          // Shared rules with no state/DISCOM remain visible in a scoped selection.
          filters.push(
            `(json_extract(payload,'$.${key}') IS NULL OR json_extract(payload,'$.${key}')=?)`,
          );
          values.push(value);
        }
      }
      if (q) {
        filters.push("instr(lower(payload),?)>0");
        values.push(q);
      }
      const where = filters.join(" AND ");
      const total = store.sql
        .prepare(`SELECT COUNT(*) AS n FROM records WHERE ${where}`)
        .get(...values).n;
      const records = store.sql
        .prepare(
          `SELECT payload,revision FROM records WHERE ${where} ORDER BY id COLLATE NOCASE LIMIT ? OFFSET ?`,
        )
        .all(...values, limit, offset)
        .map((row) => ({ ...JSON.parse(row.payload), revision: row.revision }));
      return {
        records,
        pagination: {
          total,
          limit,
          offset,
          has_more: offset + records.length < total,
        },
      };
    },
    search(raw, includeExamples = false) {
      const q = scalar(raw, "Search").toLowerCase();
      if (q.length < 2) return { results: [] };
      const normalize = (s) =>
        String(s || "")
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim();
      const needle = normalize(q),
        terms = needle.split(/\s+/).filter(Boolean);
      if (!terms.length) return { results: [] };
      const census = getReference("regulatory");
      const entities = require("./directory").directory(store.library());
      const results = [
        ...entities.states.map((r) => ({
          type: "State",
          id: r.id,
          state_id: r.id,
          title: r.name,
          status: "Directory",
          record: r,
        })),
        ...entities.discoms.map((r) => ({
          type: "DISCOM",
          id: r.id,
          state_id: r.state_id,
          discom_id: r.id,
          title: r.name || r.id,
          status: "Directory",
          record: r,
        })),
        ...store.sources().map((s) => ({
          type: "Source",
          id: s.id,
          state_id: s.jurisdiction === "central" ? null : s.jurisdiction,
          title: s.title,
          status:
            s.review_status === "reviewed"
              ? "Reviewed source"
              : "Pending source review",
          legal_status: s.legal_status,
          source_id: s.id,
          record: s,
        })),
        ...census.category_candidates.map((r) => ({
          type: "Tariff reference",
          id: `research:${r.source_id}:${r.period}:${r.tariff_code}`,
          state_id: r.jurisdiction,
          discom_id: r.licensee_id,
          title: `${r.tariff_code} · ${r.name}`,
          status: "Pending review",
          period_id: `research:${r.source_id}:${r.period}`,
          category_id: r.tariff_code,
          record: r,
        })),
      ];
      for (const p of store
        .packages()
        .filter((p) => p.publication_status === "published")) {
        try {
          require("./resolver").validatePackage(p, store);
        } catch (error) {
          if (error instanceof AtlasError) continue;
          throw error;
        }
        results.push({
          type: "Published tariff",
          id: p.atlas_version,
          state_id: p.context.state_id,
          discom_id: p.context.discom_id,
          title: `${p.rules.tariff_category?.code || ""} ${p.rules.tariff_category?.name || p.context.consumer_category_id}`,
          status: "Published",
          period_id: `published:${p.effective_from}:${p.effective_until}`,
          category_id: p.context.consumer_category_id,
          record: p,
        });
      }
      if (includeExamples)
        for (const [kind, type] of [
          ["tariffs", "Tariff"],
          ["regulatoryDocuments", "Regulation"],
        ]) {
          for (const row of store.records(kind))
            results.push({
              type,
              id: row.id,
              state_id: row.state_id,
              discom_id: row.discom_id,
              title:
                row.name ||
                row.tariff_category_name ||
                row.document_title ||
                row.id,
              status:
                row.review_status === "example"
                  ? "Generated example"
                  : "Pending record",
              record: row,
            });
        }
      const matched = results
        .map((r) => {
          const title = normalize(r.title),
            hay = normalize(
              `${r.title} ${r.state_id || ""} ${r.discom_id || ""} ${r.record.excerpt || ""} ${r.record.notes || ""}`,
            );
          const match = terms.every((t) => hay.includes(t));
          const rank =
            (r.status === "Published"
              ? 100
              : r.type === "Tariff reference"
                ? 60
                : r.type === "Source"
                  ? 45
                  : 20) +
            (title === needle ? 100 : title.includes(needle) ? 40 : 0) -
            (r.status === "Generated example" ? 100 : 0);
          return { ...r, match, rank };
        })
        .filter((r) => r.match)
        .sort((a, b) => b.rank - a.rank || a.title.localeCompare(b.title))
        .slice(0, 24)
        .map(({ match, rank, ...r }) => r);
      return { results: matched };
    },
  };
}
module.exports = { createCatalogue };
