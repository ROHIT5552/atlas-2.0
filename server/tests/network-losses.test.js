const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { createStore } = require("../atlas/store");
const { createService } = require("../atlas/service");
const { createApp } = require("../server");
const { resolve, validatePackage } = require("../atlas/resolver");
const { lossStages, simulateLosses } = require("../atlas/network-losses");
const { openAccessReview } = require("../atlas/open-access");
const { round } = require("../atlas/validation");
const {
  context,
  packageFixture,
  publish,
  settlementInput,
} = require("./fixtures");

const scenario = (rates = [3, 5], basis = "stage_input") => ({
  assessment_date: "2026-10-10",
  injection_kwh: 1000,
  stages: rates.map((loss_pct, i) => ({
    network: i ? "delivery-distribution" : "delivery-transmission",
    basis,
    loss_pct,
  })),
});
function networkPackage(store, route = "inter-state") {
  const p = packageFixture(store);
  p.context = {
    ...context,
    generator_state_id: route === "inter-state" ? "gujarat" : "maharashtra",
    generator_voltage: "33 kV",
  };
  const ref = p.components[0].source_references;
  p.components = p.components.filter(
    (c) => !c.component_id.startsWith("loss."),
  );
  const networks =
    route === "inter-state"
      ? [
          "injection-distribution",
          "injection-transmission",
          "ists",
          "delivery-transmission",
          "delivery-distribution",
        ]
      : ["delivery-transmission", "delivery-distribution"];
  const rates = route === "inter-state" ? [1, 2, 3, 4, 5] : [3, 5];
  p.rules.network_losses = {
    route,
    path_complete: true,
    stages: networks.map((network, i) => {
      const component_id = `loss.stage-${i + 1}`;
      p.components.push({
        component_id,
        value: rates[i],
        unit: "%",
        basis: "stage_input",
        source_references: ref,
      });
      return { component_id, network, basis: "stage_input" };
    }),
  };
  return p;
}
function withStore(fn) {
  const store = createStore(":memory:");
  try {
    return fn(store);
  } finally {
    store.close();
  }
}

test("sequential losses compound and reconcile energy instead of adding percentages", () => {
  const r = simulateLosses(scenario());
  assert.equal(r.delivered_kwh, 921.5);
  assert.equal(r.loss_kwh, 78.5);
  assert.equal(r.effective_loss_pct, 7.85);
  assert.deepEqual(
    r.stages.map((s) => s.loss_kwh),
    [30, 48.5],
  );
  assert.equal(r.energy_balance_residual_kwh, 0);
  assert.equal(r.status, "scenario_assessment");
  assert.equal(r.commercial_use, false);
});
test("original-injection and output-based loss definitions produce distinct ledgers", () => {
  assert.equal(
    simulateLosses(scenario([3, 5], "injected_energy")).delivered_kwh,
    920,
  );
  const r = simulateLosses(scenario([10], "stage_output"));
  assert.equal(r.delivered_kwh, 909.090909091);
  assert.equal(r.stages[0].basis_kwh, r.delivered_kwh);
  assert.ok(Math.abs(r.injection_kwh - r.loss_kwh - r.delivered_kwh) < 1e-8);
});
test("zero is explicit; missing, non-finite, negative and 100-percent rates are rejected", () => {
  assert.equal(simulateLosses(scenario([0])).delivered_kwh, 1000);
  assert.equal(
    simulateLosses({ ...scenario(), injection_kwh: 0 }).effective_loss_pct,
    0,
  );
  for (const v of [undefined, null, "", " ", true, {}, Infinity, -1, 100])
    assert.throws(() => simulateLosses(scenario([v])));
  assert.throws(
    () => simulateLosses(scenario([60, 60], "injected_energy")),
    /more energy/,
  );
  for (const stages of [[], [null], [5], Array(13).fill(scenario().stages[0])])
    assert.throws(() => simulateLosses({ ...scenario(), stages }));
});
test("scenario date and optional rate validity boundaries are enforced", () => {
  const s = scenario([3]);
  s.stages[0].effective_from = "2026-10-10";
  s.stages[0].effective_until = "2026-10-10";
  assert.equal(simulateLosses(s).delivered_kwh, 970);
  assert.throws(
    () => simulateLosses({ ...s, assessment_date: "2026-10-11" }),
    /validity period/,
  );
  assert.throws(() => simulateLosses({ ...s, assessment_date: "2026-02-30" }));
  assert.throws(() => simulateLosses({ ...s, assessment_date: undefined }));
});
test("inter-state published path uses all five networks in settlement and rejects other injection scope", () =>
  withStore((store) => {
    const p = publish(store, networkPackage(store));
    const service = createService(store);
    const r = service.calculate("losses", {
      context: p.context,
      injection_kwh: 1000,
    });
    assert.equal(r.status, "resolved");
    assert.equal(r.atlas_version, p.atlas_version);
    assert.equal(r.delivered_kwh, 858.277728);
    assert.equal(r.stages.length, 5);
    assert.ok(r.stages.every((s) => s.source_references.length));
    const settlement = service.calculate("settlement", {
      ...settlementInput(),
      context: p.context,
    });
    assert.equal(settlement.network_losses.delivered_kwh, 171.6555456);
    assert.ok(
      Math.abs(
        settlement.network_losses.delivered_kwh -
          settlement.totals.delivered_kwh,
      ) < 0.011,
    );
    assert.equal(
      resolve(store, { ...p.context, generator_state_id: "rajasthan" }).status,
      "requires_verification",
    );
    assert.equal(
      resolve(store, { ...context }).status,
      "requires_verification",
    );
  }));
test("loss-only publication works without pretending the package supports tariff or settlement", () =>
  withStore((store) => {
    const p = networkPackage(store, "intra-state");
    p.scope = ["losses"];
    p.components = p.components.filter((c) =>
      c.component_id.startsWith("loss."),
    );
    const approved = publish(store, p),
      service = createService(store);
    assert.equal(
      service.calculate("losses", {
        context: approved.context,
        injection_kwh: 1000,
      }).delivered_kwh,
      921.5,
    );
    assert.throws(
      () =>
        service.calculate("settlement", {
          context: approved.context,
          ...settlementInput(),
        }),
      /not approved/,
    );
    assert.equal(
      openAccessReview(store, { assessment_date: "2025-04-01" }).summary
        .published_network_packages,
      1,
    );
  }));
test("network publication requires complete injection scope, explicit ISTS, unique components and matching bases", () =>
  withStore((store) => {
    for (const change of [
      (p) => {
        delete p.context.generator_voltage;
      },
      (p) => {
        p.rules.network_losses.path_complete = false;
      },
      (p) => {
        p.rules.network_losses.route = "intra-state";
      },
      (p) => {
        p.rules.network_losses.stages[2].network = "dedicated-line";
      },
      (p) => {
        p.rules.network_losses.stages.push(p.rules.network_losses.stages[0]);
      },
      (p) => {
        p.rules.network_losses.stages.pop();
      },
      (p) => {
        p.rules.network_losses.stages[0].basis = "injected_energy";
      },
      (p) => {
        p.components.find((c) => c.component_id.startsWith("loss.")).unit =
          "INR/kWh";
      },
      (p) => {
        p.components.find((c) =>
          c.component_id.startsWith("loss."),
        ).source_references = [];
      },
      (p) => {
        p.rules.network_losses.stages[0] = null;
      },
      (p) => {
        p.rules.network_losses = false;
      },
      (p) => {
        p.rules.network_losses.stages.forEach((s) => {
          s.basis = "injected_energy";
        });
        p.components
          .filter((c) => c.component_id.startsWith("loss."))
          .forEach((c) => {
            c.basis = "injected_energy";
            c.value = 50;
          });
      },
    ]) {
      const p = networkPackage(store);
      change(p);
      assert.throws(() => validatePackage(p, store));
    }
  }));
test("legacy delivery template refuses cross-state and explicit injection-side requests", () =>
  withStore((store) => {
    const r = resolve(store, { ...context, mode: "example" });
    assert.equal(lossStages(r).length, 2);
    for (const generator_state_id of ["gujarat", "maharashtra"])
      assert.throws(
        () =>
          lossStages({
            ...r,
            context: {
              ...r.context,
              generator_state_id,
              generator_voltage: "11 kV",
            },
          }),
        /reviewed network/,
      );
  }));
test("output-basis reviewed paths share the same settlement and dispatch factors", () =>
  withStore((store) => {
    const p = networkPackage(store, "intra-state");
    p.rules.network_losses.stages[0].basis = "stage_output";
    p.components.find((c) => c.component_id === "loss.stage-1").basis =
      "stage_output";
    const approved = publish(store, p),
      service = createService(store);
    const r = service.calculate("losses", {
      context: approved.context,
      injection_kwh: 1000000,
    });
    const d = service.calculate("dispatch", { context: approved.context });
    assert.ok(
      Math.abs(1000000 / r.delivered_kwh - d.blocks[0].loss_multiplier) < 1e-12,
    );
    const s = service.calculate("settlement", {
      ...settlementInput(),
      context: approved.context,
    });
    assert.ok(
      Math.abs(s.network_losses.delivered_kwh - s.totals.delivered_kwh) < 1e-6,
    );
  }));
test("generated green and captive zeros stay synthetic while all four routes remain resolvable examples", () =>
  withStore((store) => {
    for (const procurement_type of [
      "third-party",
      "green",
      "captive",
      "group-captive",
    ]) {
      const r = resolve(store, {
        ...context,
        procurement_type,
        mode: "example",
      });
      assert.equal(r.status, "example");
      assert.equal(r.oa.procurement_type, procurement_type);
      assert.match(r.oa.applicability_note, /not established legal exemptions/);
      assert.equal(r.oa.banking_charge, null);
      assert.equal(
        r.oa.source_document,
        "Synthetic scenario; no regulatory source",
      );
    }
  }));
test("zero-rounded residuals normalize negative zero without masking non-finite input", () => {
  assert.equal(Object.is(round(-1e-12), -0), false);
  assert.ok(Number.isNaN(round(NaN)));
});
test("all 36 state findings retain evidence gaps and cannot mutate research or publish packages", () =>
  withStore((store) => {
    const r = openAccessReview(store);
    assert.equal(r.jurisdictions.length, 36);
    assert.equal(new Set(r.jurisdictions.map((j) => j.id)).size, 36);
    assert.equal(r.summary.numeric_loss_schedules_pending, 35);
    assert.equal(r.official_recheck.checks.length, 18);
    assert.ok(r.jurisdictions.every((j) => !j.official_recheck.checks));
    assert.equal(r.commercial_use, false);
    assert.ok(
      r.jurisdictions.every(
        (j) =>
          j.sources.length &&
          j.remaining_checks.length === 7 &&
          (j.id === "maharashtra"
            ? j.numeric_loss_rates.length === 3
            : j.numeric_loss_rates === null),
      ),
    );
    r.jurisdictions[0].sources[0].url = "modified";
    r.logic_checks[0].detail = "modified";
    assert.notEqual(
      openAccessReview(store).jurisdictions[0].sources[0].url,
      "modified",
    );
    assert.notEqual(openAccessReview(store).logic_checks[0].detail, "modified");
    assert.equal(
      openAccessReview(store, { state_id: "arunachal-pradesh" }).jurisdictions
        .length,
      1,
    );
    assert.match(
      openAccessReview(store, { assessment_date: "2025-04-01" }).date_note,
      /does not establish/,
    );
    assert.throws(
      () => openAccessReview(store, { state_id: "unknown" }),
      /Unknown/,
    );
    assert.throws(() => openAccessReview(store, { state_id: ["maharashtra"] }));
    assert.equal(store.packages().length, 0);
    assert.equal(store.sources().length, 0);
  }));
test("seed totals follow their sequential formula; unverified shared eligibility is absent", () =>
  withStore((store) => {
    for (const r of store.library().lossRules) {
      assert.ok(
        Math.abs(
          r.total_technical_loss_pct -
            (1 -
              (1 - r.transmission_loss_pct / 100) *
                (1 - r.wheeling_loss_pct / 100)) *
              100,
        ) < 1e-6,
      );
      assert.equal(r.review_status, "example");
    }
    assert.ok(
      store
        .library()
        .openAccessRules.every(
          (r) =>
            r.oa_threshold_conventional_mw === null &&
            r.oa_threshold_green_energy_kw === null &&
            r.nodal_agency_st === null &&
            r.nodal_agency_lt_mt === null,
        ),
    );
    assert.ok(
      store
        .library()
        .oaCharges.every(
          (r) =>
            r.wheeling_loss_pct === null && r.transmission_loss_pct === null,
        ),
    );
  }));
test("migration corrects untouched templates once and preserves edited values and packages", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-loss-migration-"));
  const filename = path.join(dir, "atlas.sqlite");
  let store;
  try {
    store = createStore(filename);
    const rows = store.library().lossRules.slice(0, 2);
    // Existing WeKnora installations already own migration 3.
    store.sql
      .prepare("INSERT OR IGNORE INTO migrations VALUES (3, datetime('now'))")
      .run();
    store.sql.prepare("DELETE FROM migrations WHERE version=4").run();
    rows.forEach((r, i) =>
      store.sql
        .prepare(
          "UPDATE records SET payload=?,revision=? WHERE kind=? AND id=?",
        )
        .run(
          JSON.stringify({
            ...r,
            total_technical_loss_pct: 91,
            loss_method: "old",
          }),
          i + 1,
          "lossRules",
          r.id,
        ),
    );
    const p = publish(store);
    store.close();
    store = createStore(filename);
    assert.ok(
      store.sql.prepare("SELECT 1 FROM migrations WHERE version=3").get(),
    );
    assert.ok(
      store.sql.prepare("SELECT 1 FROM migrations WHERE version=4").get(),
    );
    const corrected = store
      .library()
      .lossRules.find((r) => r.id === rows[0].id);
    assert.notEqual(corrected.total_technical_loss_pct, 91);
    assert.equal(
      store.library().lossRules.find((r) => r.id === rows[1].id)
        .total_technical_loss_pct,
      91,
    );
    assert.equal(
      store.getPackage(p.atlas_version).publication_status,
      "published",
    );
    const auditCount = store.sql
      .prepare(
        "SELECT COUNT(*) AS n FROM audit WHERE action='CORRECT_GENERATED_OA_EXAMPLES'",
      )
      .get().n;
    store.close();
    store = createStore(filename);
    assert.equal(
      store.sql
        .prepare(
          "SELECT COUNT(*) AS n FROM audit WHERE action='CORRECT_GENERATED_OA_EXAMPLES'",
        )
        .get().n,
      auditCount,
    );
  } finally {
    store?.close();
    assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("research API, documented calculators and assumption responses work without granting approval", async (t) => {
  const store = createStore(":memory:");
  const app = createApp(store, {
    config: { ...require("../platform/config").readConfig({}), logging: false },
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    store.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api/v2/atlas`;
  const response = await fetch(`${base}/open-access?state_id=delhi`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).jurisdictions[0].name, "Delhi");
  assert.equal(
    (await fetch(`${base}/open-access?state_id=unknown`)).status,
    404,
  );
  const result = await fetch(`${base}/calculate/loss-scenario`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(scenario()),
  });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).delivered_kwh, 921.5);
  const rejected = await fetch(`${base}/calculate/loss-scenario`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(scenario([""])),
  });
  assert.equal(rejected.status, 422);
  const api = await (await fetch(`${base}/openapi.json`)).json();
  assert.ok(api.paths["/open-access"]);
  assert.ok(
    api.paths["/calculate/{kind}"].post.parameters[0].schema.enum.includes(
      "loss-scenario",
    ),
  );
  assert.equal(store.packages().length, 0);
});
