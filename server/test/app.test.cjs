"use strict";

const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const crypto = require("node:crypto");
const app = require("../src/app");

let server;
let baseUrl;
let accessToken;
const testEmail = `ci-${crypto.randomUUID()}@example.test`;
const testPassword = "SafeTestPassword-2026!";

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

test("registration creates a normal user and returns a bearer token", async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "CI Test User", email: testEmail, password: testPassword })
  });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.success, true);
  assert.equal(body.user.email, testEmail);
  assert.equal(body.user.role, "user");
  assert.equal(typeof body.accessToken, "string");
  assert.equal("password_hash" in body.user, false);
  accessToken = body.accessToken;
});

test("duplicate registration is rejected without creating another account", async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "CI Test User", email: testEmail, password: testPassword })
  });
  assert.equal(response.status, 409);
});

test("login rejects an incorrect password", async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: testEmail, password: "WrongPassword-2026!" })
  });
  assert.equal(response.status, 401);
});

test("login and authenticated profile return only public user fields", async () => {
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: testEmail, password: testPassword })
  });
  const loginBody = await login.json();
  assert.equal(login.status, 200);
  assert.equal(loginBody.success, true);
  assert.equal(loginBody.user.email, testEmail);
  assert.equal("password_hash" in loginBody.user, false);

  const profile = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${loginBody.accessToken}` }
  });
  const profileBody = await profile.json();
  assert.equal(profile.status, 200);
  assert.equal(profileBody.user.email, testEmail);
});

test("protected profile rejects missing and tampered bearer tokens", async () => {
  const missing = await fetch(`${baseUrl}/api/auth/me`);
  assert.equal(missing.status, 401);

  const tampered = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${accessToken}tampered` }
  });
  assert.equal(tampered.status, 401);
});

test("registration enforces a minimum password length", async () => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Weak User", email: `weak-${crypto.randomUUID()}@example.test`, password: "short" })
  });
  assert.equal(response.status, 422);
});
