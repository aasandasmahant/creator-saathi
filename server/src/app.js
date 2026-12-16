"use strict";

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { clientOrigins } = require("./config/env");
const routes = require("./routes");
const { notFound, errorHandler } = require("./middleware/errorHandler");
const { createRateLimiter } = require("./middleware/rateLimit");

const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    // Requests without an Origin header include health checks and server-to-server calls.
    if (!origin || clientOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json({ limit: "100kb" }));
const testMode = process.env.NODE_ENV === "test";
app.use("/api/auth/login", createRateLimiter({ scope: "auth-login", limit: testMode ? 1000 : 10, windowSeconds: 15 * 60 }));
app.use("/api/auth/register", createRateLimiter({ scope: "auth-register", limit: testMode ? 1000 : 5, windowSeconds: 60 * 60 }));
app.use("/api", routes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
