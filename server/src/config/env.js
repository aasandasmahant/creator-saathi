"use strict";

const crypto = require("node:crypto");
require("dotenv").config();

const rawPort = process.env.PORT || "5000";
const port = Number(rawPort);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const nodeEnv = process.env.NODE_ENV || "development";
const clientOrigins = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const configuredJwtSecret = process.env.JWT_SECRET || "";
if (nodeEnv === "production" && configuredJwtSecret.length < 32) {
  throw new Error("JWT_SECRET must contain at least 32 characters in production");
}

module.exports = {
  port,
  nodeEnv,
  clientOrigins,
  jwtSecret: configuredJwtSecret || crypto.randomBytes(48).toString("hex")
};
