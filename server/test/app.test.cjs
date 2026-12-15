"use strict";

const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const app = require("../src/app");

let server;
let baseUrl;

before(async () => {
  server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

test("GET /api/health reports application and database status", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.application, "Creator Saathi");
  assert.equal(body.database.connected, true);
  assert.equal(body.database.integrity, "ok");
  assert.deepEqual(body.database.missingTables, []);
});

test("unknown API routes return a consistent 404 response", async () => {
  const response = await fetch(`${baseUrl}/api/route-that-does-not-exist`);
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.equal(body.success, false);
  assert.equal(body.message, "API route not found");
});

test("CORS does not grant access to an unconfigured origin", async () => {
  const response = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: "https://untrusted.invalid" }
  });

  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("malformed JSON receives HTTP 400 without leaking a stack trace", async () => {
  const response = await fetch(`${baseUrl}/api/example`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid-json"
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.success, false);
  assert.equal(body.message, "Invalid request body");
  assert.equal("stack" in body, false);
});

test("oversized JSON receives HTTP 413", async () => {
  const response = await fetch(`${baseUrl}/api/example`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payload: "x".repeat(110 * 1024) })
  });
  const body = await response.json();

  assert.equal(response.status, 413);
  assert.equal(body.success, false);
  assert.equal(body.message, "Request body is too large");
});
