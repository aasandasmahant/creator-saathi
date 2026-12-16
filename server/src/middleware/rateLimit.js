"use strict";

const crypto = require("node:crypto");
const { db } = require("../config/database");

function createRateLimiter({ scope, limit, windowSeconds }) {
  if (!scope || !Number.isSafeInteger(limit) || limit < 1 ||
      !Number.isSafeInteger(windowSeconds) || windowSeconds < 1) {
    throw new TypeError("A valid scope, limit and windowSeconds are required");
  }

  return function rateLimit(req, res, next) {
    try {
      // Do not trust X-Forwarded-For unless a trusted proxy is explicitly configured.
      const address = req.socket?.remoteAddress || "unknown";
      const addressHash = crypto.createHash("sha256").update(address).digest("hex");
      const key = scope + ":" + addressHash;
      const now = Math.floor(Date.now() / 1000);
      const resetAt = now + windowSeconds;

      db.prepare("DELETE FROM auth_rate_limits WHERE reset_at <= ?").run(now);
      db.prepare(`
        INSERT INTO auth_rate_limits(bucket_key, hit_count, reset_at)
        VALUES(?, 1, ?)
        ON CONFLICT(bucket_key) DO UPDATE SET
          hit_count = CASE WHEN auth_rate_limits.reset_at <= ? THEN 1 ELSE auth_rate_limits.hit_count + 1 END,
          reset_at = CASE WHEN auth_rate_limits.reset_at <= ? THEN ? ELSE auth_rate_limits.reset_at END
      `).run(key, resetAt, now, now, resetAt);

      const bucket = db.prepare(
        "SELECT hit_count, reset_at FROM auth_rate_limits WHERE bucket_key = ?"
      ).get(key);

      if (bucket.hit_count > limit) {
        const retryAfter = Math.max(1, bucket.reset_at - now);
        res.set("Retry-After", String(retryAfter));
        return res.status(429).json({
          success: false,
          message: "Too many authentication attempts. Try again later.",
          retryAfter
        });
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { createRateLimiter };
