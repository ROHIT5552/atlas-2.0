const { resolve, requireResolution, validatePackage } = require("./resolver");
const { AtlasError, context, text, voltageMatches } = require("./validation");
const calc = require("./calculations");
const {
  networkLosses,
  simulateLosses,
  lossStages,
} = require("./network-losses");
const { reviewCoverage } = require("./regulatory-review");
function createService(store) {
  const resolution = (input) =>
    resolve(
      store,
      input.context
        ? {
            ...input.context,
            atlas_version: input.atlas_version || input.context.atlas_version,
            historical_replay: input.historical_replay,
          }
        : input,
    );
  return {
    resolution,
    coverage() {
      const l = store.library(),
        packages = store.packages(),
        sources = store.sources(),
        today = new Date().toISOString().slice(0, 10),
        published = packages.filter(
          (p) => p.publication_status === "published",
        );
      const recheck = reviewCoverage(l, published);
      return {
        example_states: l.states.length,
        example_discoms: l.discoms.length,
        example_tariffs: l.tariffs.filter((t) => t.review_status === "example")
          .length,
        published_packages: published.length,
        reviewed_sources: sources.filter((s) => s.review_status === "reviewed")
          .length,
        pending_sources: sources.filter((s) => s.review_status !== "reviewed")
          .length,
        draft_packages: packages.filter((p) => p.publication_status === "draft")
          .length,
        overdue_source_ids: sources
          .filter((s) => s.next_check_date && s.next_check_date < today)
          .map((s) => s.id),
        packages: published.map((p) => ({
          atlas_version: p.atlas_version,
          context: p.context,
          effective_from: p.effective_from,
          effective_until: p.effective_until,
          reviewed_by: p.reviewed_by,
          scope: p.scope,
        })),
        regulatory_review: recheck.summary,
        state_coverage: recheck.states,
        warnings: [
          "Generated records are examples. Coverage counts represent published applicability packages, not blanket jurisdiction approval.",
          "The dated regulatory recheck is incomplete. Research references and candidate extracts do not establish commercial coverage.",
        ],
      };
    },
    createPackage(input, actor) {
      return store.createPackage(validatePackage(input, store), actor);
    },
    transition(version, next, actor, notes) {
      const p = store.getPackage(version);
      if (!p) throw new AtlasError("Package not found", 404);
      if (next !== "withdrawn") validatePackage(p, store);
      if (next === "published") {
        const overlap = store
          .packages()
          .find(
            (q) =>
              q.publication_status === "published" &&
              q.atlas_version !== version &&
              [
                "state_id",
                "discom_id",
                "consumer_category_id",
                "voltage_level",
                "procurement_type",
                "connection_type",
                "generator_state_id",
                "generator_voltage",
              ].every((k) => (q.context[k] || "") === (p.context[k] || "")) &&
              q.effective_from <= p.effective_until &&
              p.effective_from <= q.effective_until,
          );
        if (overlap)
          throw new AtlasError(
            "Withdraw the superseded package before publishing an overlapping replacement.",
            409,
            "overlapping_package",
            [overlap.atlas_version],
          );
      }
      return store.transition(version, next, actor, notes);
    },
    calculate(kind, input) {
      if (kind === "change") return calc.change(input);
      if (kind === "loss-scenario") return simulateLosses(input);
      const r = requireResolution(resolution(input));
      const neededScope = {
        bill: "bill",
        settlement: "settlement",
        "settlement-compare": "settlement",
        dispatch: "dispatch",
        losses: "losses",
      }[kind];
      if (
        r.status === "resolved" &&
        neededScope &&
        !r.scope?.includes(neededScope) &&
        !(
          kind === "losses" &&
          r.scope?.some((s) => ["settlement", "dispatch"].includes(s))
        )
      )
        throw new AtlasError(
          `Package is not approved for ${neededScope} calculations`,
          422,
          "requires_verification",
          [neededScope],
        );
      if (r.status === "example" && input.example_banking_policy) {
        r.rules.banking_policy = input.example_banking_policy;
        r.warnings.push(
          "Banking policy is an explicit scenario assumption supplied by the user.",
        );
      }
      if (kind === "captive")
        return {
          ...calc.captive({
            ...input,
            thresholds:
              r.status === "resolved"
                ? r.rules.captive_thresholds
                : input.thresholds,
          }),
          atlas_version: r.atlas_version,
          example_snapshot: r.example_snapshot,
        };
      if (kind === "dispatch") return calc.dispatch(r);
      if (kind === "losses") return networkLosses(r, input);
      if (kind === "bill") return calc.bill(r, input);
      if (kind === "settlement") return calc.settlement(r, input);
      if (kind === "settlement-compare")
        return {
          atlas_version: r.atlas_version,
          results: ["no-banking", "slot-banking"].map((mode) => {
            try {
              return calc.settlement(r, { ...input, settlement_mode: mode });
            } catch (e) {
              if (!(e instanceof AtlasError)) throw e;
              return {
                settlement_mode: mode,
                status: "requires_verification",
                error: e.message,
                missing_fields: e.details,
              };
            }
          }),
        };
      if (kind === "routes")
        return {
          context: r.context,
          status: r.status,
          atlas_version: r.atlas_version,
          example_snapshot: r.example_snapshot,
          network_loss_stages: lossStages(r),
          segments: [
            {
              segment: "Injection connection",
              state_id: r.context.generator_state_id || null,
              voltage: r.context.generator_voltage || null,
              approval_status:
                r.rules.route?.injection_approval || "unassessed",
            },
            {
              segment: "Transmission network",
              components: r.components.filter((c) =>
                ["oa.transmission", "loss.transmission"].includes(
                  c.component_id,
                ),
              ),
            },
            {
              segment: "Distribution network",
              components: r.components.filter((c) =>
                ["oa.wheeling", "loss.wheeling"].includes(c.component_id),
              ),
            },
            {
              segment: "Consumer connection",
              discom_id: r.context.discom_id,
              voltage: r.context.voltage_level,
              components: r.components.filter((c) =>
                ["oa.css", "oa.as", "oa.sldc", "oa.scheduling"].includes(
                  c.component_id,
                ),
              ),
              approval_status: r.rules.route?.consumer_approval || "unassessed",
            },
          ],
          warnings: [
            ...r.warnings,
            "Multi-state transmission paths require a separately reviewed route definition.",
          ],
        };
      throw new AtlasError("Unknown calculator", 404);
    },
    saveProject(input, actor) {
      const c = context(input.context || {}, store.library());
      const r = resolve(store, c);
      if (
        r.conflicts.length ||
        r.missing_fields.some((f) => f.startsWith("supported_"))
      )
        throw new AtlasError(
          "Project context has unsupported or conflicting entities",
          422,
          "context_conflict",
        );
      return store.saveProject({ ...input, context: c }, actor);
    },
    savePassport(projectId, input, actor) {
      const p = store.projects().find((p) => p.id === projectId);
      if (!p) throw new AtlasError("Project not found", 404);
      const r = requireResolution(
        resolve(store, {
          ...p.context,
          atlas_version: input.atlas_version,
          historical_replay: input.historical_replay,
        }),
      );
      return store.savePassport(
        projectId,
        {
          ...r,
          assumptions: p.assumptions,
          project_revision: p.revision,
          ges_id: p.ges_id,
          generator_id: p.generator_id,
        },
        actor,
      );
    },
    compareVersions(a, b) {
      const before = store.getPackage(a),
        after = store.getPackage(b);
      if (!before || !after)
        throw new AtlasError("Both package versions are required", 404);
      const ids = new Set(
        [...before.components, ...after.components].map((c) => c.component_id),
      );
      const changes = [...ids]
        .map((id) => {
          const old = before.components.find((c) => c.component_id === id),
            next = after.components.find((c) => c.component_id === id);
          return {
            component_id: id,
            before: old || null,
            after: next || null,
            delta:
              old && next && old.unit === next.unit && old.basis === next.basis
                ? Number(next.value) - Number(old.value)
                : null,
          };
        })
        .filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after));
      const affected = store
        .passports()
        .filter((p) => p.resolution.atlas_version === a);
      return {
        before_version: a,
        after_version: b,
        changes,
        rules_changed:
          JSON.stringify(before.rules) !== JSON.stringify(after.rules),
        affected_project_ids: [...new Set(affected.map((p) => p.project_id))],
        affected_passport_ids: affected.map((p) => p.id),
        automatic_recalculation: false,
        action:
          "Review applicability and explicitly create a new passport; previous passports remain immutable.",
      };
    },
    calendar(input) {
      const c = context(input, store.library());
      if (!c.discom_id || !c.consumer_category_id || !c.voltage_level)
        throw new AtlasError("Select DISCOM, category and voltage");
      return {
        entries: store
          .packages()
          .filter(
            (p) =>
              p.context.discom_id === c.discom_id &&
              p.context.consumer_category_id === c.consumer_category_id &&
              p.context.voltage_level === c.voltage_level,
          )
          .map((p) => ({
            atlas_version: p.atlas_version,
            status: p.publication_status,
            effective_from: p.effective_from,
            effective_until: p.effective_until,
            energy: p.components.find(
              (c) => c.component_id === "tariff.energy",
            ),
            fac: p.components.find((c) => c.component_id === "tariff.fac"),
          })),
        examples: store
          .library()
          .tariffs.filter(
            (t) =>
              t.discom_id === c.discom_id &&
              t.consumer_category_id === c.consumer_category_id &&
              voltageMatches(t.voltage_level, c.voltage_level),
          ),
        note: "FAC changes need their actual effective period. Annual example FAC values are unverified.",
      };
    },
    assistant(input) {
      const question = text(input.question, "Question", 2000),
        r = resolution(input);
      if (r.status !== "resolved")
        return {
          status: "requires_verification",
          answer:
            "There is no published, reviewed package for this context. No regulatory answer can be established from the examples.",
          missing_fields: r.missing_fields,
          citations: [],
        };
      const tokens =
        question
          .toLowerCase()
          .match(/[a-z]{3,}/g)
          ?.filter(
            (t) =>
              ![
                "what",
                "which",
                "does",
                "the",
                "are",
                "for",
                "this",
                "and",
                "with",
                "how",
                "much",
                "please",
              ].includes(t),
          ) || [];
      const components = r.components.filter((c) =>
        tokens.some((t) =>
          JSON.stringify({
            id: c.component_id,
            basis: c.basis,
            description: c.description,
          })
            .toLowerCase()
            .includes(t),
        ),
      );
      if (!components.length)
        return {
          status: "requires_verification",
          atlas_version: r.atlas_version,
          answer:
            "The approved package has no matching provision. Refine the question or review additional evidence.",
          citations: [],
        };
      return {
        status: "evidence_found",
        atlas_version: r.atlas_version,
        effective_from: r.effective_from,
        effective_until: r.effective_until,
        answer:
          "Matching approved component records. This search retrieves evidence and does not infer further legal applicability.",
        components,
        citations: components.flatMap((c) =>
          c.source_references.map((ref) => ({
            ...ref,
            source: store.sources().find((s) => s.id === ref.source_id),
          })),
        ),
      };
    },
    feed(product, input) {
      const r = requireResolution(resolution(input)),
        scopes = {
          lens: ["tariff", "bill"],
          "load-dna": ["tariff", "dispatch"],
          gridflex: ["settlement"],
          ledger: ["settlement"],
          connect: ["connect"],
          guard: ["guard"],
          lfde: ["dispatch"],
          vpp: ["dispatch"],
        };
      if (!scopes[product])
        throw new AtlasError("Unknown product contract", 404);
      const missing =
        r.status === "resolved"
          ? scopes[product].filter((s) => !r.scope?.includes(s))
          : [];
      if (missing.length)
        throw new AtlasError(
          "Package has not been approved for this product scope",
          422,
          "requires_verification",
          missing,
        );
      return {
        contract_version: "2.0.0",
        product,
        ...r,
        integration_status: "adapter_available",
        warnings: [
          ...r.warnings,
          "The downstream app must persist atlas_version with its analysis. An available feed does not establish an app connection.",
        ],
      };
    },
  };
}
module.exports = { createService };
