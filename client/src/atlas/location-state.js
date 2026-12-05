import { LIBRARY_PAGES, pageFromLocation, pagePath } from "./routes.js";

const STORAGE_KEY = "atlas.navigation.v1";
const SHARE_PREFIX = "#filters=";
const CONTEXT_FIELDS = [
  "state_id",
  "discom_id",
  "consumer_category_id",
  "voltage_level",
  "generator_state_id",
  "generator_voltage",
  "procurement_type",
  "assessment_date",
  "mode",
  "financial_year",
  "connection_type",
];
const TARIFF_FIELDS = [
  "tariff_state_id",
  "tariff_discom_id",
  "tariff_period_id",
  "tariff_category_id",
  "tariff_show_examples",
];
const MAP_FIELDS = ["map_topic", "map_panel", "map_layout"];
const ENUMS = new Map([
  ["mode", ["published", "example"]],
  ["procurement_type", ["third-party", "green", "captive", "group-captive"]],
  ["tariff_show_examples", ["true", "false"]],
  ["map_topic", LIBRARY_PAGES.filter((page) => page !== "brain-map")],
  ["map_panel", ["map", "coverage"]],
  ["map_layout", ["diagram", "outline"]],
]);

function validValue(key, value) {
  if (
    value.length > 200 ||
    [...value].some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  )
    return false;
  if (ENUMS.has(key)) return ENUMS.get(key).includes(value);
  if (key === "assessment_date" && value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return (
      Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)
    );
  }
  return true;
}

function safeParams(input, fields) {
  const params = new URLSearchParams(input);
  const selected = new URLSearchParams();
  for (const key of fields) {
    const value = params.get(key);
    if (value !== null && validValue(key, value)) selected.set(key, value);
  }
  return selected;
}

function savedFields(page) {
  return [
    ...CONTEXT_FIELDS,
    ...TARIFF_FIELDS,
    ...MAP_FIELDS,
    ...(page === "review" ? ["source_id"] : []),
  ];
}

function sectionHash(hash) {
  return /^#[A-Za-z][\w-]{0,100}$/.test(hash) ? hash : "";
}

function sharedParams(hash) {
  if (hash.length > 8000) return "";
  try {
    return decodeURIComponent(hash.slice(SHARE_PREFIX.length));
  } catch {
    return "";
  }
}

export function readAtlasLocation(browser = globalThis) {
  const { pathname, search, hash } = browser.location;
  const page = pageFromLocation(search, hash, pathname);
  const path = pagePath(page);
  const fields = savedFields(page);
  const legacy = new URLSearchParams(search);
  const legacyLibrary = legacy.get("view") === "library" && pathname === "/";
  const hasShare = hash.startsWith(SHARE_PREFIX);
  const incoming = safeParams(hasShare ? sharedParams(hash) : legacy, fields);
  const entryParams = browser.history.state?.atlas;
  let params = incoming;

  if (!hasShare && !legacy.has("view") && !incoming.size) {
    let stored = "";
    if (entryParams?.path === path) stored = entryParams.params ?? "";
    else {
      try {
        stored = browser.sessionStorage.getItem(STORAGE_KEY) ?? "";
      } catch {
        // The current history entry still works when tab storage is blocked.
      }
    }
    params = safeParams(stored, fields);
  }

  if (legacyLibrary && page === "tariffs") {
    if (params.has("tariff_state_id"))
      params.set("state_id", params.get("tariff_state_id"));
    if (params.has("tariff_discom_id"))
      params.set("discom_id", params.get("tariff_discom_id"));
    params = safeParams(params, fields);
  }

  const anchor =
    hasShare || (legacyLibrary && LIBRARY_PAGES.includes(hash.slice(1)))
      ? ""
      : sectionHash(hash);
  return { page, path, anchor, params };
}

export function contextFromParams(params, defaults) {
  const context = { ...defaults };
  for (const key of CONTEXT_FIELDS) {
    if (params.has(key)) context[key] = params.get(key);
  }
  if (!params.has("discom_id") && context.state_id !== defaults.state_id)
    context.discom_id = "";
  return context;
}

function storeLocation(route, params, push, browser) {
  const serialized = params.toString();
  const href = route.path + route.anchor;
  const currentUrl =
    browser.location.pathname + browser.location.search + browser.location.hash;
  const currentState = browser.history.state;
  const atlas = { path: route.path, params: serialized };
  if (push) {
    browser.history.pushState({ atlas }, "", href);
  } else if (
    currentUrl !== href ||
    currentState?.atlas?.path !== route.path ||
    currentState.atlas.params !== serialized
  ) {
    browser.history.replaceState({ ...currentState, atlas }, "", href);
  }
  try {
    browser.sessionStorage.setItem(STORAGE_KEY, serialized);
  } catch {
    // The location and its history entry are already up to date.
  }
}

export function syncAtlasLocation(browser = globalThis) {
  const route = readAtlasLocation(browser);
  storeLocation(route, route.params, false, browser);
  return route;
}

export function readAtlasParams(browser = globalThis) {
  return readAtlasLocation(browser).params;
}

export function replaceAtlasParams(update, browser = globalThis) {
  const route = readAtlasLocation(browser);
  update(route.params);
  storeLocation(
    route,
    safeParams(route.params, savedFields(route.page)),
    false,
    browser,
  );
}

function applyValues(params, updates) {
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined || value === null) params.delete(key);
    else params.set(key, value);
  }
}

export function navigateAtlas(
  page,
  context,
  viewParams,
  hash,
  browser = globalThis,
) {
  const current = syncAtlasLocation(browser);
  const path = pagePath(page);
  const destination = pageFromLocation("", "", path);
  const anchor = sectionHash(hash);
  const params = new URLSearchParams(current.params);
  for (const key of CONTEXT_FIELDS) params.delete(key);
  applyValues(params, context);
  applyValues(params, viewParams);
  const next = safeParams(params, savedFields(destination));
  const route = { page: destination, path, anchor, params: next };
  const push =
    destination !== current.page ||
    (anchor !== "" && anchor !== current.anchor) ||
    (Object.keys(viewParams).length > 0 &&
      next.toString() !== current.params.toString());
  storeLocation(route, next, push, browser);
  return route;
}

export function sharedPageHref(page, context, params = readAtlasParams()) {
  const fields = [...CONTEXT_FIELDS];
  if (page === "tariffs") fields.push(...TARIFF_FIELDS);
  if (page === "brain-map") fields.push(...MAP_FIELDS);
  if (page === "review") fields.push("source_id");
  const values = new URLSearchParams(params);
  applyValues(values, context);
  const state = safeParams(values, fields).toString();
  return (
    pagePath(page) + (state ? SHARE_PREFIX + encodeURIComponent(state) : "")
  );
}
