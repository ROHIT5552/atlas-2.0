const { AtlasError } = require("./validation");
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
      const filters = ["kind=?"],
        values = [kind];
      for (const key of ["state_id", "discom_id", "review_status"]) {
        const value = scalar(query[key], key, 150);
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
    search(raw) {
      const q = scalar(raw, "Search").toLowerCase();
      if (q.length < 2) return { results: [] };
      const results = [
        ["states", "State"],
        ["discoms", "DISCOM"],
        ["tariffs", "Tariff"],
        ["regulatoryDocuments", "Regulation"],
      ].flatMap(([kind, type]) =>
        this.page(kind, { q, limit: "6" }).records.map((row) => ({
          type,
          id: row.id,
          state_id: row.state_id || (type === "State" ? row.id : null),
          discom_id: row.discom_id || (type === "DISCOM" ? row.id : null),
          title:
            row.name ||
            row.tariff_category_name ||
            row.title ||
            row.document_title ||
            row.id,
          record: row,
        })),
      );
      return { results };
    },
  };
}
module.exports = { createCatalogue };
