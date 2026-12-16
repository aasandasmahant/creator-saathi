"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { test } = require("node:test");

const serverRoot = path.resolve(__dirname, "..");

function loadEnv(overrides) {
  return spawnSync(process.execPath, ["-e", "require('./src/config/env')"], {
    cwd: serverRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: "5000",
      CLIENT_ORIGIN: "https://creator.example",
      JWT_SECRET: "a-unique-production-secret-with-more-than-32-characters",
      ...overrides
    }
  });
}

test("production environment accepts a valid HTTPS origin and strong JWT secret", () => {
  const result = loadEnv({});
  assert.equal(result.status, 0, result.stderr);
});

test("production environment rejects a missing frontend origin", () => {
  const result = loadEnv({ CLIENT_ORIGIN: "" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /CLIENT_ORIGIN/);
});

test("production environment rejects insecure HTTP frontend origins", () => {
  const result = loadEnv({ CLIENT_ORIGIN: "http://creator.example" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /HTTPS/);
});

test("production environment rejects short and placeholder JWT secrets", () => {
  for (const JWT_SECRET of ["short-secret", "changeme"]) {
    const result = loadEnv({ JWT_SECRET });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /JWT_SECRET/);
  }
});

test("production environment rejects malformed frontend origin URLs", () => {
  const result = loadEnv({ CLIENT_ORIGIN: "https://creator.example/dashboard" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /origins only/);
});

test("environment rejects unsupported NODE_ENV and invalid PORT values", () => {
  const invalidMode = loadEnv({ NODE_ENV: "staging" });
  assert.notEqual(invalidMode.status, 0);
  assert.match(invalidMode.stderr, /NODE_ENV/);

  const invalidPort = loadEnv({ PORT: "5000abc" });
  assert.notEqual(invalidPort.status, 0);
  assert.match(invalidPort.stderr, /PORT/);
});
