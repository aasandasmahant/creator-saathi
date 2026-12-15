"use strict";

require("dotenv").config();

const rawPort = process.env.PORT || "5000";
const port = Number(rawPort);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const clientOrigins = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

module.exports = {
  port,
  nodeEnv: process.env.NODE_ENV || "development",
  clientOrigins
};
