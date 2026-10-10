// Imports an official document candidate. No applicability, source review or tariff approval is inferred.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { createStore } = require("./store");
async function main() {
  const url =
    "https://www.mahadiscom.in/consumer/wp-content/uploads/2025/06/Order_Case-No.75-of-2025.pdf";
  const store = createStore();
  try {
    const existing = store.sources().find((s) => s.url === url);
    if (existing) {
      console.log(
        `Pilot evidence candidate already registered: ${existing.id}`,
      );
      return;
    }
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok)
      throw new Error(`Official source download failed (${response.status})`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.subarray(0, 5).toString() !== "%PDF-")
      throw new Error("Official source did not return a PDF");
    const hash = createHash("sha256").update(bytes).digest("hex");
    const folder = path.join(path.dirname(store.filename), "evidence");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, `merc-case-75-2025-${hash.slice(0, 12)}.pdf`),
      bytes,
    );
    const source = store.saveSource(
      {
        title: "MERC Case No. 75 of 2025 — MSEDCL review order (candidate)",
        url,
        authority: "Maharashtra Electricity Regulatory Commission",
        jurisdiction: "maharashtra",
        legal_status: "unassessed",
        publication_date: "2025-06-25",
        document_hash: hash,
        page: "1–2",
        excerpt:
          "Official PDF retrieved for independent review. Page 1 identifies a review of the MYT order in Case No. 217 of 2024. Confirm operative dates, subsequent proceedings, corrections, category applicability, FAC and complete billing rules before using any values. No tariff components have been extracted or approved.",
      },
      "workspace-import",
    );
    console.log(
      `Registered official evidence candidate ${source.id}; status: unassessed, pending independent review.`,
    );
  } finally {
    store.close();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
