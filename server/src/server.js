"use strict";

const app = require("./app");
const { port } = require("./config/env");
const { close: closeDatabase } = require("./config/database");

const server = app.listen(port, "0.0.0.0", () => {
  console.log(`Creator Saathi API running on port ${port}`);
});

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; shutting down Creator Saathi API`);

  const forceExit = setTimeout(() => {
    console.error("Graceful shutdown timed out; closing remaining connections");
    server.closeAllConnections?.();
    try {
      closeDatabase();
    } finally {
      process.exit(1);
    }
  }, 10000);
  forceExit.unref();

  server.close((error) => {
    clearTimeout(forceExit);
    if (error) {
      console.error("HTTP server shutdown failed:", error.message);
      process.exitCode = 1;
    }
    try {
      closeDatabase();
    } catch (databaseError) {
      console.error("Database shutdown failed:", databaseError.message);
      process.exitCode = 1;
    }
    if (process.exitCode) process.exit(process.exitCode);
  });

  server.closeIdleConnections?.();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
