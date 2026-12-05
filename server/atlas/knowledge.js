const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { AtlasError, text, same, date } = require("./validation");
const { tariffLibrary } = require("./tariff-library");
const { createWeKnora } = require("./weknora");
const { sourceApplicability } = require("./source-applicability");
const topics = ["rates", "tod", "conditions", "search"];
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const hashEqual = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  a.toLowerCase() === b.toLowerCase();
function createKnowledge(store, options = {}) {
  const remote = options.remote || createWeKnora(options.config);
  const indexing = new Set();
  if (!store.isPostgres)
    store.sql.exec(`CREATE TABLE IF NOT EXISTS knowledge_documents (
      source_id TEXT PRIMARY KEY REFERENCES sources(id), payload TEXT NOT NULL CHECK(json_valid(payload)));
      INSERT OR IGNORE INTO migrations VALUES (3, datetime('now'));`);
  const documents = () =>
    store.isPostgres
      ? store.knowledgeDocuments()
      : store.sql
          .prepare("SELECT payload FROM knowledge_documents ORDER BY source_id")
          .all()
          .map((r) => JSON.parse(r.payload));
  const audit = (actor, action, sourceId, detail) => {
    if (store.isPostgres) return store.audit(actor, action, sourceId, detail);
    const id = randomUUID(),
      at = new Date().toISOString();
    store.sql.prepare("INSERT INTO audit VALUES (?,?,?,?,?,?)").run(
      id,
      actor,
      action,
      sourceId,
      JSON.stringify({
        id,
        user: actor,
        action,
        entity_id: sourceId,
        ...detail,
        timestamp: at,
      }),
      at,
    );
  };
  const save = (binding) =>
    store.isPostgres
      ? store.saveKnowledgeDocument(binding)
      : store.sql
          .prepare(
            "INSERT INTO knowledge_documents VALUES (?,?) ON CONFLICT(source_id) DO UPDATE SET payload=excluded.payload",
          )
          .run(binding.source_id, JSON.stringify(binding));
  function sourceScope(source) {
    const scope = sourceApplicability(source);
    if (scope.applicability_scope !== "unassessed") return scope;
    const binding = documents().find(
      (b) =>
        b.source_id === source.id &&
        b.origin === remote.config.origin &&
        hashEqual(b.document_hash, source.document_hash),
    );
    return binding?.applicability_scope
      ? {
          ...scope,
          applicability_scope: binding.applicability_scope,
          discom_id: binding.discom_id,
          discom_ids: binding.discom_id ? [binding.discom_id] : [],
        }
      : scope;
  }
  function selection(input) {
    const topic = input.topic || "search";
    if (!topics.includes(topic))
      throw new AtlasError("Choose rates, ToD, conditions or document search");
    const evidenceMode = input.evidence_mode || "research";
    if (!["research", "reviewed"].includes(evidenceMode))
      throw new AtlasError("Unknown evidence mode");
    const data = tariffLibrary(store, input);
    const period = data.periods.find((p) => p.id === data.selected_period_id);
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const defaultDay =
      period?.effective_until && today > period.effective_until
        ? period.effective_until
        : today;
    const day =
      input.assessment_date ||
      (period?.effective_from > defaultDay
        ? period.effective_from
        : defaultDay);
    date(day);
    if (
      period &&
      ((period.effective_from && day < period.effective_from) ||
        (period.effective_until && day > period.effective_until))
    )
      throw new AtlasError(
        "Choose a research date within the selected tariff period.",
      );
    const sources = store.sources().filter((s) => {
      const scope = sourceScope(s);
      return (
        scope.applicability_scope !== "unassessed" &&
        (!scope.state_id || same(scope.state_id, data.state.id)) &&
        (scope.applicability_scope !== "discom" ||
          scope.discom_ids.includes(data.discom.id)) &&
        (!s.effective_from || s.effective_from <= day) &&
        (!s.effective_until || s.effective_until >= day) &&
        (!s.publication_date || s.publication_date <= day) &&
        !["withdrawn", "superseded", "draft"].includes(s.legal_status) &&
        (evidenceMode !== "reviewed" ||
          (s.review_status === "reviewed" && s.effective_from))
      );
    });
    const bindings = documents().filter(
      (b) =>
        b.origin === remote.config.origin &&
        b.parse_status === "completed" &&
        sources.some(
          (s) =>
            s.id === b.source_id && hashEqual(s.document_hash, b.document_hash),
        ) &&
        (!b.discom_id || same(b.discom_id, data.discom.id)),
    );
    return { data, period, topic, day, sources, bindings, evidenceMode };
  }
  function base(s) {
    return {
      context: {
        state: s.data.state,
        discom: s.data.discom,
        period: s.period,
        category: s.data.detail
          ? { code: s.data.detail.code, name: s.data.detail.name }
          : null,
        assessment_date: s.day,
      },
      commercial_use: false,
      engine: "atlas_records",
      ai_generated: false,
      citations: [],
      passages: [],
      facts: [],
      warnings: [
        s.period?.source_type === "example"
          ? "Generated example values are unverified and cannot support an approved calculation."
          : "Research assistance does not approve rates or establish complete legal applicability.",
      ],
    };
  }
  function references(s) {
    const c = s.data.detail;
    return [
      ...new Map(
        [
          ...(c?.sources || []),
          ...(c?.rates.flatMap((r) => r.source_references) || []),
          ...(c?.tod.flatMap((t) => t.source_references || []) || []),
        ].map((ref) => [`${ref.url || ref.title}:${ref.page}`, ref]),
      ).values(),
    ].map((ref) => ({ ...ref, review_status: c.review_status }));
  }
  function mapPassages(rows, s) {
    if (!Array.isArray(rows))
      throw new AtlasError(
        "WeKnora returned an unsupported search result.",
        503,
        "invalid_retrieval",
      );
    if (rows.length > 200)
      throw new AtlasError(
        "WeKnora returned too many source references.",
        503,
        "invalid_retrieval",
      );
    return rows
      .map((r) => {
        const binding = s.bindings.find(
          (b) =>
            b.knowledge_id === r.knowledge_id &&
            b.kb_id === r.knowledge_base_id,
        );
        const source = s.sources.find((v) => v.id === binding?.source_id);
        if (
          !source ||
          typeof r.content !== "string" ||
          !r.content.trim() ||
          !r.id
        )
          throw new AtlasError(
            "WeKnora returned a passage outside the selected document scope. The answer was withheld.",
            503,
            "scope_mismatch",
          );
        return {
          id: String(r.id),
          text: r.content.slice(0, 12000),
          source_id: source.id,
          title: source.title,
          url: source.url,
          review_status: source.review_status,
          effective_from: source.effective_from,
          effective_until: source.effective_until,
          source_locators: Array.isArray(r.source_locators)
            ? r.source_locators
                .filter(
                  (l) =>
                    l.type === "pdf" &&
                    Number.isInteger(l.page) &&
                    l.page > 0 &&
                    l.page < 100000,
                )
                .slice(0, 20)
                .map((l) => ({
                  type: "pdf",
                  page: l.page,
                  partial: Boolean(l.partial),
                }))
            : [],
          source_page: source.page || null,
          clause: source.clause || null,
          document_hash: binding.document_hash,
          kind: "document_passage",
        };
      })
      .slice(0, 20);
  }
  function localNotes(question, s) {
    const words =
      question
        .toLowerCase()
        .match(/[a-z0-9]{3,}/g)
        ?.filter(
          (w) =>
            ![
              "the",
              "what",
              "for",
              "are",
              "and",
              "this",
              "does",
              "how",
              "with",
            ].includes(w),
        ) || [];
    return s.sources
      .map((source) => ({
        source,
        score: words.filter((w) =>
          `${source.title} ${source.excerpt}`.toLowerCase().includes(w),
        ).length,
      }))
      .filter((r) => r.score > 0 && r.source.excerpt)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map(({ source }) => ({
        id: source.id,
        source_id: source.id,
        title: source.title,
        text: source.excerpt,
        url: source.url,
        page: source.page,
        clause: source.clause,
        review_status: source.review_status,
        effective_from: source.effective_from,
        effective_until: source.effective_until,
        kind: "research_note",
        document_hash: source.document_hash,
      }));
  }
  return {
    status: () => ({
      configured: remote.configured,
      generation_enabled: remote.config.generation,
      indexed_documents: documents().filter(
        (b) => b.origin === remote.config.origin,
      ).length,
      message: remote.configured
        ? "WeKnora connection configured. Check the service and index sources in Data review."
        : "Local tariff facts and research notes are available. Document search and AI explanations await WeKnora setup.",
    }),
    check: async (signal) => ({
      connected: true,
      knowledge_bases: await remote.check(signal),
    }),
    documents: () => ({
      documents: documents()
        .filter((b) => b.origin === remote.config.origin)
        .map(({ origin, ...b }) => ({
          ...b,
          current_revision: store
            .sources()
            .some(
              (s) =>
                s.id === b.source_id &&
                hashEqual(s.document_hash, b.document_hash),
            ),
        })),
      sources: store
        .sources()
        .filter((s) => s.document_hash)
        .map((s) => ({
          id: s.id,
          title: s.title,
          jurisdiction: s.jurisdiction,
          ...sourceScope(s),
        })),
    }),
    async index(input, actor, signal) {
      if (!remote.configured)
        throw new AtlasError(
          "Configure the WeKnora server connection first.",
          503,
          "weknora_not_configured",
        );
      const sourceId = text(input.source_id, "Source", 100),
        kbId = text(input.kb_id, "Knowledge base", 150);
      const source = store.sources().find((s) => s.id === sourceId);
      if (!source?.document_hash)
        throw new AtlasError(
          "The registered source needs its document SHA-256 before indexing.",
        );
      const scope = sourceScope(source);
      if (scope.applicability_scope === "discom" && input.state_wide === true)
        throw new AtlasError(
          "A licensee-specific source cannot be indexed as state-wide",
        );
      if (
        scope.applicability_scope === "discom" &&
        input.discom_id &&
        !scope.discom_ids.includes(input.discom_id)
      )
        throw new AtlasError(
          "The indexing DISCOM is outside the source applicability",
        );
      if (scope.state_id && !scope.discom_id) {
        if (input.discom_id) {
          const discom = store
            .library()
            .discoms.find(
              (d) =>
                same(d.id, input.discom_id) && same(d.state_id, scope.state_id),
            );
          if (!discom)
            throw new AtlasError(
              "Choose a DISCOM belonging to this source's state.",
            );
          scope.discom_id = discom.id;
          if (
            scope.applicability_scope === "discom" &&
            !scope.discom_ids.includes(discom.id)
          )
            throw new AtlasError(
              "The indexing DISCOM is outside the source applicability",
            );
          scope.applicability_scope = "discom";
          scope.discom_ids = [discom.id];
        } else if (input.state_wide !== true)
          throw new AtlasError(
            "Confirm state-wide scope or select the source's DISCOM before indexing.",
          );
        else if (scope.applicability_scope === "discom")
          throw new AtlasError(
            "A licensee-specific source cannot be indexed as state-wide",
          );
        else scope.applicability_scope = "state";
      }
      const existing = documents().find(
        (b) =>
          b.source_id === source.id &&
          hashEqual(b.document_hash, source.document_hash) &&
          b.origin === remote.config.origin,
      );
      if (existing) {
        if (existing.kb_id !== kbId)
          throw new AtlasError(
            "This source is already linked to a different knowledge base.",
            409,
          );
        return { document: existing, already_indexed: true };
      }
      const evidenceDir = path.resolve(remote.config.evidenceDir);
      if (indexing.has(source.id))
        throw new AtlasError(
          "This source is already being indexed. Check its status shortly.",
          409,
        );
      indexing.add(source.id);
      try {
        let bytes;
        let files;
        try {
          files = fs.readdirSync(evidenceDir, { withFileTypes: true });
        } catch {
          throw new AtlasError(
            "Atlas's evidence folder is unavailable. Preserve the registered PDF there before indexing.",
            409,
            "evidence_missing",
          );
        }
        for (const item of files) {
          if (!item.isFile() || !item.name.toLowerCase().endsWith(".pdf"))
            continue;
          const target = path.join(evidenceDir, item.name);
          if (fs.statSync(target).size > 50 * 1024 * 1024) continue;
          const candidate = fs.readFileSync(target);
          if (hashEqual(sha(candidate), source.document_hash)) {
            bytes = candidate;
            break;
          }
        }
        if (!bytes)
          throw new AtlasError(
            "No matching PDF is preserved in Atlas's evidence folder. Add the exact registered document there first.",
            409,
            "evidence_missing",
          );
        const form = new FormData();
        form.append(
          "file",
          new Blob([bytes], { type: "application/pdf" }),
          `atlas-${source.id}-${source.document_hash.slice(0, 12)}.pdf`,
        );
        form.append("fileName", source.title);
        form.append(
          "metadata",
          JSON.stringify({
            atlas_source_id: source.id,
            atlas_sha256: source.document_hash,
            review_status: source.review_status,
          }),
        );
        form.append(
          "process_config",
          JSON.stringify({ summary_enabled: false, graph_enabled: false }),
        );
        form.append("channel", "api");
        const doc = await remote.upload(kbId, form, signal);
        if (!doc?.id || doc.knowledge_base_id !== kbId)
          throw new AtlasError(
            "WeKnora returned an unexpected document binding.",
            503,
          );
        if (
          doc.atlas_duplicate &&
          (!hashEqual(doc.metadata?.atlas_sha256, source.document_hash) ||
            doc.metadata?.atlas_source_id !== source.id)
        )
          throw new AtlasError(
            "WeKnora already has this file, but its Atlas revision could not be verified. Check the existing document in WeKnora before retrying.",
            409,
            "unverified_duplicate",
          );
        const binding = {
          source_id: source.id,
          kb_id: kbId,
          knowledge_id: String(doc.id),
          origin: remote.config.origin,
          document_hash: source.document_hash,
          title: source.title,
          ...scope,
          parse_status: doc.parse_status || "pending",
          indexed_by: actor,
          indexed_at: new Date().toISOString(),
        };
        await save(binding);
        await audit(actor, "INDEX_WEKNORA_SOURCE", source.id, {
          kb_id: kbId,
          knowledge_id: binding.knowledge_id,
          document_hash: binding.document_hash,
        });
        return { document: binding };
      } finally {
        indexing.delete(source.id);
      }
    },
    async refresh(sourceId, actor, signal) {
      const binding = documents().find(
        (b) => b.source_id === sourceId && b.origin === remote.config.origin,
      );
      if (!binding)
        throw new AtlasError(
          "Indexed source not found for this WeKnora connection.",
          404,
        );
      const doc = await remote.document(binding.knowledge_id, signal);
      if (
        doc?.id !== binding.knowledge_id ||
        doc.knowledge_base_id !== binding.kb_id
      )
        throw new AtlasError("WeKnora document scope changed.", 503);
      binding.parse_status = doc.parse_status || "unknown";
      binding.checked_at = new Date().toISOString();
      await save(binding);
      await audit(actor, "CHECK_WEKNORA_SOURCE", sourceId, {
        parse_status: binding.parse_status,
      });
      return { document: binding };
    },
    async ask(input, signal) {
      const s = selection(input),
        result = base(s),
        c = s.data.detail;
      if (s.topic !== "search") {
        result.citations = references(s);
        if (!c || (s.evidenceMode === "reviewed" && !c.commercial_use))
          return {
            ...result,
            status: "requires_verification",
            answer:
              "No published tariff record is available for this selection.",
          };
        if (s.topic === "rates") {
          result.facts = c.rates.flatMap((r) =>
            r.charges.map((v) => ({
              ...v,
              voltage: r.voltage,
              band: r.band || null,
              conditions: r.conditions,
              review_status: r.review_status,
            })),
          );
          result.answer = result.facts.length
            ? "Recorded rates for the selected category. Values below come directly from Atlas records."
            : "This category is identified, but its rate bands have not yet been extracted.";
        } else if (s.topic === "tod") {
          result.facts = c.tod.flatMap((t) =>
            t.slots.map((slot) => ({
              ...slot,
              voltage: t.voltage,
              voltage_scope: t.voltage_scope,
              conditions: t.conditions,
              normal_energy_rate: t.normal_energy_rate,
              effective_from: slot.effective_from || t.effective_from,
              effective_until: slot.effective_until || t.effective_until,
              review_status: t.review_status,
            })),
          );
          result.answer = result.facts.length
            ? "Recorded time-of-day slots for this category and period. Check seasonal dates, meter and load conditions; research extracts await independent review."
            : "No ToD schedule is linked to this category and period. This does not establish a zero ToD charge.";
        } else {
          result.facts = [
            ...c.conditions,
            ...c.rates.flatMap((r) => r.conditions),
          ].map((v) => ({ text: v }));
          result.answer =
            "Recorded conditions and review gaps. Complete eligibility and billing applicability still require source review.";
        }
        return {
          ...result,
          status: result.facts.length
            ? "records_found"
            : "requires_verification",
        };
      }
      const question = text(input.question, "Question", 2000);
      result.question = question;
      result.passages = localNotes(question, s);
      result.answer = result.passages.length
        ? "Matching research notes. These are recorded extraction notes, not verbatim document passages or an AI answer."
        : "No matching research note was found in this scope. Try a document title or another term, or check source indexing in Data review.";
      result.status = result.passages.length
        ? "notes_found"
        : "requires_verification";
      if (remote.configured && s.bindings.length) {
        try {
          const contextualQuestion = `${s.data.state.name}; ${s.data.discom.name}; ${s.period?.label || s.day}; category ${c?.code || c?.name || "unselected"}; as of ${s.day}. ${question}`;
          result.passages = mapPassages(
            await remote.search(contextualQuestion, s.bindings, signal),
            s,
          );
          result.engine = "weknora_retrieval";
          result.status = result.passages.length
            ? "evidence_found"
            : "requires_verification";
          result.answer = result.passages.length
            ? "Matching passages from the selected source documents. Review the original context before relying on an interpretation."
            : "No matching passage was found in the indexed documents.";
          result.warnings.push(
            "Documents are filtered by jurisdiction, licensee, recorded dates and review status. A document may cover several tariff periods or categories; check the passage against the selection.",
          );
        } catch (error) {
          if (signal?.aborted) throw error;
          result.warnings.push(
            error instanceof AtlasError
              ? error.message
              : "WeKnora search is unavailable.",
          );
          result.degraded = true;
        }
      } else
        result.warnings.push(
          remote.configured
            ? "No completed document index is linked to this source scope yet."
            : "WeKnora is not connected. Showing local research notes only.",
        );
      result.can_explain =
        result.engine === "weknora_retrieval" &&
        result.passages.length > 0 &&
        remote.config.generation;
      result.citations = result.passages.map(({ text: excerpt, ...p }) => p);
      return result;
    },
    async explain(input, signal) {
      const s = selection({ ...input, topic: "search" }),
        question = text(input.question, "Question", 2000);
      if (!s.bindings.length)
        throw new AtlasError(
          "Index matching source documents before requesting an AI explanation.",
          409,
          "documents_not_indexed",
        );
      const generated = await remote.explain(
        `${s.data.state.name}; ${s.data.discom.name}; ${s.period?.label || s.day}; category ${s.data.detail?.code || "unselected"}. ${question}`,
        s.bindings,
        signal,
      );
      const passages = mapPassages(generated.references, s);
      return {
        ...base(s),
        status: "ai_explanation",
        engine: "weknora_qa",
        ai_generated: true,
        question,
        answer: generated.answer,
        passages,
        citations: passages.map(({ text: excerpt, ...p }) => p),
        warnings: [
          "AI explanation awaiting human review. Citations identify retrieved documents; they do not certify every generated claim. Tariff calculations continue to use reviewed Atlas packages.",
        ],
      };
    },
  };
}
module.exports = { createKnowledge };
