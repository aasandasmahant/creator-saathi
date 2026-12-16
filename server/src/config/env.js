"use strict";

const crypto = require("node:crypto");
require("dotenv").config();

const nodeEnv = process.env.NODE_ENV || "development";
if (!["development", "test", "production"].includes(nodeEnv)) {
  throw new Error("NODE_ENV must be development, test, or production");
}

const rawPort = process.env.PORT === undefined ? "5000" : process.env.PORT;
const port = Number(rawPort);
if (!/^\\d+$/.test(String(rawPort)) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const clientOrigins = (process.env.CLIENT_ORIGIN || (nodeEnv === "production" ? "" : "http://localhost:5173"))
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

if (nodeEnv === "production" && clientOrigins.length === 0) {
  throw new Error("CLIENT_ORIGIN must contain at least one HTTPS frontend origin in production");
}

for (const origin of clientOrigins) {
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error("CLIENT_ORIGIN must contain valid origin URLs");
  }
  if (parsed.origin !== origin || parsed.username || parsed.password) {
    throw new Error("CLIENT_ORIGIN entries must be origins only, without paths or credentials");
  }
  if (nodeEnv === "production" && parsed.protocol !== "https:") {
    throw new Error("CLIENT_ORIGIN entries must use HTTPS in production");
  }
}

const configuredJwtSecret = process.env.JWT_SECRET || "";
const weakSecretValues = new Set(["changeme", "change-me", "secret", "your_jwt_secret", "replace_me"]);
if (nodeEnv === "production" &&
    (configuredJwtSecret.length < 32 || weakSecretValues.has(configuredJwtSecret.toLowerCase()))) {
  throw new Error("JWT_SECRET must be a unique secret containing at least 32 characters in production");
}

module.exports = {
  port,
  nodeEnv,
  clientOrigins,
  jwtSecret: configuredJwtSecret || crypto.randomBytes(48).toString("hex")
};
