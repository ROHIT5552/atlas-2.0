// Compatibility boundary. The original calculation module is preserved in the Git baseline.
const { createStore } = require("../atlas/store");
const { createService } = require("../atlas/service");
const { AtlasError, same } = require("../atlas/validation");
let store;
const repository = () => store || (store = createStore());
const service = () => createService(repository());
const db = new Proxy(
  {},
  {
    get: (_, key) =>
      key === "auditLogs"
        ? repository().auditLogs()
        : repository().library()[key],
  },
);
const methods = {
  getStats: () => service().coverage(),
  getRegulatoryProfile: (input) => service().resolution(input),
  getStates: (filters = {}) =>
    db.states.filter((r) =>
      Object.entries(filters).every(
        ([k, v]) =>
          !v ||
          (k === "search"
            ? r.name.toLowerCase().includes(String(v).toLowerCase())
            : same(r[k], v)),
      ),
    ),
  getDiscoms: (filters = {}) =>
    db.discoms.filter((r) =>
      Object.entries(filters).every(
        ([k, v]) =>
          !v ||
          (k === "search"
            ? r.name.toLowerCase().includes(String(v).toLowerCase())
            : same(r[k], v)),
      ),
    ),
  getStateById: (id) => db.states.find((r) => same(r.id, id)) || null,
  getDiscomById: (id) => db.discoms.find((r) => same(r.id, id)) || null,
  auditDiscomBill: (input) => service().calculate("bill", input),
  simulateSettlementWaterfall: (input) =>
    service().calculate("settlement", input),
  structureCaptiveEquity: (input) => service().calculate("captive", input),
  generate96BlockDispatchVector: (input) =>
    service().calculate("dispatch", input),
  simulateRegulatoryChangeImpact: (input) =>
    service().calculate("change", input),
  getGridFlexSettlement: (input) => service().feed("gridflex", input),
  getLensAuditRules: (input) => service().feed("lens", input),
  getLedgerReconciliation: (input) => service().feed("ledger", input),
  getVppDsmRules: (input) => service().feed("vpp", input),
};
const queryEngine = new Proxy(methods, {
  get: (target, key) =>
    target[key] ||
    (() => {
      throw new AtlasError(
        `${String(key)} belongs to the retired v1 contract. Use server/atlas/service or the v2 SDK.`,
        410,
        "contract_retired",
      );
    }),
});
module.exports = {
  db,
  queryEngine,
  close: () => {
    store?.close();
    store = null;
  },
};
