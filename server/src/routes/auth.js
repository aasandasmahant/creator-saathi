"use strict";

const express = require("express");
const crypto = require("node:crypto");
const { promisify } = require("node:util");
const { db } = require("../config/database");
const { jwtSecret } = require("../config/env");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
const scrypt = promisify(crypto.scrypt);
const TOKEN_TTL_SECONDS = 60 * 60;

function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function validEmail(email) {
  return email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  if (typeof stored !== "string") return false;
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !/^[a-f0-9]{32}$/.test(saltHex || "") ||
      !/^[a-f0-9]{128}$/.test(hashHex || "")) return false;

  const derived = await scrypt(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(hashHex, "hex");
  return crypto.timingSafeEqual(derived, expected);
}

function createAccessToken(userId) {
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({
    sub: userId,
    iat: now,
    exp: now + TOKEN_TTL_SECONDS
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", jwtSecret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role
  };
}

router.post("/register", async (req, res, next) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;

    if (name.length < 2 || name.length > 80) {
      return res.status(422).json({ success: false, message: "Name must be 2 to 80 characters" });
    }
    if (!validEmail(email)) {
      return res.status(422).json({ success: false, message: "Enter a valid email address" });
    }
    if (typeof password !== "string" || password.length < 12 || password.length > 128) {
      return res.status(422).json({ success: false, message: "Password must be 12 to 128 characters" });
    }

    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) {
      return res.status(409).json({ success: false, message: "An account with this email already exists" });
    }

    const passwordHash = await hashPassword(password);
    const result = db.prepare(
      "INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, 'user', 'active')"
    ).run(name, email, passwordHash);

    const user = db.prepare(
      "SELECT id, name, email, role FROM users WHERE id = ?"
    ).get(Number(result.lastInsertRowid));

    return res.status(201).json({
      success: true,
      user,
      accessToken: createAccessToken(user.id),
      tokenType: "Bearer",
      expiresIn: TOKEN_TTL_SECONDS
    });
  } catch (error) {
    if (String(error.code || "").startsWith("SQLITE_CONSTRAINT") ||
        String(error.message || "").includes("UNIQUE constraint failed: users.email")) {
      return res.status(409).json({ success: false, message: "An account with this email already exists" });
    }
    return next(error);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;

    if (!validEmail(email) || typeof password !== "string" ||
        password.length < 1 || password.length > 128) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

    const user = db.prepare(
      "SELECT id, name, email, password_hash, role, status FROM users WHERE email = ?"
    ).get(email);

    const passwordValid = user
      ? await verifyPassword(password, user.password_hash)
      : false;

    if (!user || !passwordValid || user.status !== "active") {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

    return res.json({
      success: true,
      user: publicUser(user),
      accessToken: createAccessToken(user.id),
      tokenType: "Bearer",
      expiresIn: TOKEN_TTL_SECONDS
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/logout", requireAuth, (req, res, next) => {\n  try {\n    const tokenHash = crypto.createHash("sha256").update(req.accessToken).digest("hex");\n    db.prepare("INSERT OR IGNORE INTO revoked_access_tokens (token_hash, expires_at) VALUES (?, ?)")\n      .run(tokenHash, req.authPayload.exp);\n    return res.json({ success: true, message: "Signed out successfully" });\n  } catch (error) {\n    return next(error);\n  }\n});\n\nrouter.get("/me", requireAuth, (req, res) => {
  res.json({ success: true, user: publicUser(req.user) });
});

module.exports = router;
