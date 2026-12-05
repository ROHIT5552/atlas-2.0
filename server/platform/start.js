const { readConfig } = require("./config");
const { createStore } = require("../atlas/store");
const { createApp } = require("../server");
const path = require("node:path");
const { importReview } = require("../atlas/import-regulatory-review");
const VERSION = require("../package.json").version;

async function start() {
  const config = readConfig();
  let store;
  if (config.storage === "postgresql") {
    if (config.bootstrapResearch)
      throw new Error(
        "Migrate the seeded Atlas database before starting PostgreSQL storage.",
      );
    const { createPostgresStore } = require("../atlas/postgres-store");
    store = createPostgresStore(process.env.ATLAS_POSTGRES_URL);
    try {
      if (!(await store.ping())) throw new Error();
    } catch (error) {
      await store.close();
      if (error.code === "ATLAS_REFERENCE_DATA_UNAVAILABLE") throw error;
      throw new Error("Atlas could not open the migrated PostgreSQL database.");
    }
  } else {
    store = createStore();
  }
  try {
    if (config.bootstrapResearch)
      importReview(store, path.join(__dirname, "../reference/evidence"));
  } catch (error) {
    await store.close();
    throw error;
  }
  const app = createApp(store, { config });
  const log = app.locals.telemetry.log;
  const server = app.listen(config.port, config.host, () =>
    log({
      event: "service.started",
      version: VERSION,
      host: config.host,
      port: config.port,
      database_backend: config.storage,
    }),
  );
  server.requestTimeout = config.requestTimeout;
  server.headersTimeout = Math.min(15000, config.requestTimeout);
  server.keepAliveTimeout = 5000;
  let stopping = false;
  const shutdown = (signal, exitCode = 0) => {
    if (stopping) return;
    stopping = true;
    app.locals.draining = true;
    log({ event: "service.stopping", signal });
    const deadline = setTimeout(() => {
      server.closeAllConnections();
      process.exit(exitCode || 1);
    }, config.shutdownTimeout).unref();
    server.close(async () => {
      try {
        await store.close();
      } catch {
        exitCode ||= 1;
      }
      clearTimeout(deadline);
      process.exit(exitCode);
    });
  };
  server.on("error", (err) => {
    log({ event: "service.listen_failed", code: err.code });
    shutdown("listen_error", 1);
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => shutdown(signal));
  process.once("uncaughtException", () => {
    log({ event: "service.fatal", code: "uncaught_exception" });
    shutdown("uncaught_exception", 1);
  });
  process.once("unhandledRejection", () => {
    log({ event: "service.fatal", code: "unhandled_rejection" });
    shutdown("unhandled_rejection", 1);
  });
  return { app, server, shutdown };
}
module.exports = { start };
