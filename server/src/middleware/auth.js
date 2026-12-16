"use strict";

const crypto = require("node:crypto");
const { db } = require("../config/database");
const { jwtSecret } = require("../config/env");

function verifyToken(token) {
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payloadPart, signaturePart] = parts;
  const expected = crypto
    .createHmac("sha256", jwtSecret)
    .update(payloadPart)
    .digest();

  let supplied;
  try {
    supplied = Buffer.from(signaturePart, "base64url");
  } catch {
    return null;
  }

  if (supplied.length !== expected.length ||
      !crypto.timingSafeEqual(supplied, expected)) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (!payload || !Number.isInteger(payload.sub) ||
      !Number.isInteger(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) {
    return null;
  }

  return payload;
}

function requireAuth(req, res, next) {
  const header = req.get("authorization") || "";
  const match = header.match(/^Bearer\s+([A-Za-z0-9_.-]+)$/i);

  if (!match) {
    return res.status(401).json({
      success: false,
      message: "Authentication required"
    });
  }

  const payload = verifyToken(match[1]);
  if (!payload) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired access token"
    });
  }

  try {
    const tokenHash = crypto.createHash("sha256").update(match[1]).digest("hex");
    const revoked = db.prepare(
      "SELECT 1 FROM revoked_access_tokens WHERE token_hash = ? AND expires_at > ?"
    ).get(tokenHash, Math.floor(Date.now() / 1000));
    if (revoked) {
      return res.status(401).json({
        success: false,
        message: "Access token has been revoked"
      });
    }

    const user = db.prepare(
      "SELECT id, name, email, role, status FROM users WHERE id = ?"
    ).get(payload.sub);

    if (!user || user.status !== "active") {
      return res.status(401).json({
        success: false,
        message: "Account is unavailable"
      });
    }

    req.user = user;\n    req.accessToken = match[1];\n    req.authPayload = payload;
    return next();
  } catch (error) {
    return next(error);
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Access forbidden"
      });
    }

    return next();
  };
}

module.exports = { requireAuth, requireRole, verifyToken };
