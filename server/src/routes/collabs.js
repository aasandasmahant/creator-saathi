"use strict";

const express = require("express");
const { db } = require("../config/database");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
const MAX_PAGE_SIZE = 30;

function validHttpUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function creatorProfile(userId) {
  return db.prepare(
    "SELECT user_id AS userId, display_name AS displayName, bio, avatar_url AS avatarUrl, created_at AS createdAt, updated_at AS updatedAt FROM creator_profiles WHERE user_id = ?"
  ).get(userId) || null;
}

router.get("/creators", requireAuth, (req, res, next) => {
  try {
    const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Number.parseInt(req.query.limit, 10) || 12));
    const offset = (page - 1) * limit;
    const term = `%${search.replace(/[%_]/g, "")}%`;
    const where = search ? "WHERE (cp.display_name LIKE ? OR cp.bio LIKE ?)" : "";
    const params = search ? [term, term] : [];
    const total = db.prepare(
      `SELECT COUNT(*) AS total FROM creator_profiles cp ${where}`
    ).get(...params).total;
    const creators = db.prepare(
      `SELECT cp.user_id AS userId, cp.display_name AS displayName, cp.bio, cp.avatar_url AS avatarUrl,
              u.name AS accountName,
              (SELECT COUNT(*) FROM follows f WHERE f.following_id = cp.user_id) AS followersCount,
              (SELECT COUNT(*) FROM collaboration_requests cr
                 WHERE cr.receiver_id = cp.user_id AND cr.status = 'accepted') AS collaborationsCount
       FROM creator_profiles cp
       JOIN users u ON u.id = cp.user_id
       WHERE u.status = 'active' ${search ? "AND (cp.display_name LIKE ? OR cp.bio LIKE ?)" : ""}
       ORDER BY followersCount DESC, cp.display_name COLLATE NOCASE ASC
       LIMIT ? OFFSET ?`
    ).all(...(search ? [term, term, limit, offset] : [limit, offset]));
    return res.json({
      success: true,
      creators,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/creators/me", requireAuth, (req, res) => {
  return res.json({ success: true, profile: creatorProfile(req.user.id) });
});

router.put("/creators/me", requireAuth, (req, res, next) => {
  try {
    const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "";
    const bio = typeof req.body?.bio === "string" ? req.body.bio.trim() : "";
    const avatarUrl = typeof req.body?.avatarUrl === "string" ? req.body.avatarUrl.trim() : "";

    if (displayName.length < 2 || displayName.length > 60) {
      return res.status(422).json({ success: false, message: "Display name must be 2 to 60 characters" });
    }
    if (bio.length > 500) {
      return res.status(422).json({ success: false, message: "Bio must be 500 characters or fewer" });
    }
    if (avatarUrl.length > 500 || !validHttpUrl(avatarUrl)) {
      return res.status(422).json({ success: false, message: "Avatar URL must be a valid HTTP or HTTPS URL" });
    }

    db.prepare(
      `INSERT INTO creator_profiles (user_id, display_name, bio, avatar_url)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         display_name = excluded.display_name,
         bio = excluded.bio,
         avatar_url = excluded.avatar_url,
         updated_at = CURRENT_TIMESTAMP`
    ).run(req.user.id, displayName, bio, avatarUrl);

    db.prepare(
      "UPDATE users SET role = 'creator', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND role = 'user'"
    ).run(req.user.id);

    return res.json({ success: true, profile: creatorProfile(req.user.id) });
  } catch (error) {
    return next(error);
  }
});

router.get("/collabs/requests", requireAuth, (req, res, next) => {
  try {
    const box = req.query.box === "sent" ? "sent" : "inbox";
    const status = ["pending", "accepted", "rejected", "cancelled"].includes(req.query.status)
      ? req.query.status : "";
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;
    const ownerColumn = box === "sent" ? "cr.sender_id" : "cr.receiver_id";
    const otherColumn = box === "sent" ? "cr.receiver_id" : "cr.sender_id";
    const where = `${ownerColumn} = ? ${status ? "AND cr.status = ?" : ""}`;
    const params = status ? [req.user.id, status] : [req.user.id];
    const total = db.prepare(
      `SELECT COUNT(*) AS total FROM collaboration_requests cr WHERE ${where}`
    ).get(...params).total;
    const requests = db.prepare(
      `SELECT cr.id, cr.sender_id AS senderId, cr.receiver_id AS receiverId,
              cr.message, cr.response_message AS responseMessage, cr.status,
              cr.created_at AS createdAt, cr.updated_at AS updatedAt,
              cp.display_name AS otherDisplayName, cp.avatar_url AS otherAvatarUrl,
              u.name AS otherAccountName
       FROM collaboration_requests cr
       JOIN users u ON u.id = ${otherColumn}
       LEFT JOIN creator_profiles cp ON cp.user_id = ${otherColumn}
       WHERE ${where}
       ORDER BY CASE WHEN cr.status = 'pending' THEN 0 ELSE 1 END, cr.created_at DESC
       LIMIT ? OFFSET ?`
    ).all(...params, limit, offset);
    return res.json({
      success: true, box, requests,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/collabs/requests", requireAuth, (req, res, next) => {
  try {
    const receiverId = Number(req.body?.receiverId);
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!Number.isSafeInteger(receiverId) || receiverId < 1) {
      return res.status(422).json({ success: false, message: "A valid creator ID is required" });
    }
    if (receiverId === req.user.id) {
      return res.status(422).json({ success: false, message: "You cannot send a collaboration request to yourself" });
    }
    if (message.length < 10 || message.length > 1000) {
      return res.status(422).json({ success: false, message: "Message must be 10 to 1000 characters" });
    }
    if (!creatorProfile(req.user.id)) {
      return res.status(403).json({ success: false, message: "Complete your creator profile before sending requests" });
    }
    const receiver = db.prepare(
      `SELECT u.id FROM users u JOIN creator_profiles cp ON cp.user_id = u.id
       WHERE u.id = ? AND u.status = 'active'`
    ).get(receiverId);
    if (!receiver) {
      return res.status(404).json({ success: false, message: "Active creator not found" });
    }
    const existing = db.prepare(
      "SELECT id FROM collaboration_requests WHERE sender_id = ? AND receiver_id = ? AND status = 'pending'"
    ).get(req.user.id, receiverId);
    if (existing) {
      return res.status(409).json({ success: false, message: "A pending request already exists" });
    }

    const result = db.prepare(
      "INSERT INTO collaboration_requests (sender_id, receiver_id, message) VALUES (?, ?, ?)"
    ).run(req.user.id, receiverId, message);
    const request = db.prepare(
      "SELECT id, sender_id AS senderId, receiver_id AS receiverId, message, status, created_at AS createdAt FROM collaboration_requests WHERE id = ?"
    ).get(Number(result.lastInsertRowid));
    return res.status(201).json({ success: true, request });
  } catch (error) {
    if (String(error.code || "").startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ success: false, message: "A pending request already exists" });
    }
    return next(error);
  }
});

router.patch("/collabs/requests/:id/respond", requireAuth, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const decision = req.body?.decision;
    const responseMessage = typeof req.body?.responseMessage === "string"
      ? req.body.responseMessage.trim() : "";
    if (!Number.isSafeInteger(id) || id < 1 ||
        !["accepted", "rejected"].includes(decision) ||
        responseMessage.length > 500) {
      return res.status(422).json({ success: false, message: "Valid request ID and accepted/rejected decision are required" });
    }
    const result = db.prepare(
      `UPDATE collaboration_requests
       SET status = ?, response_message = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND receiver_id = ? AND status = 'pending'`
    ).run(decision, responseMessage, id, req.user.id);
    if (result.changes !== 1) {
      return res.status(404).json({ success: false, message: "Pending collaboration request not found" });
    }
    return res.json({ success: true, request: db.prepare(
      "SELECT id, status, response_message AS responseMessage, updated_at AS updatedAt FROM collaboration_requests WHERE id = ?"
    ).get(id) });
  } catch (error) {
    return next(error);
  }
});

router.patch("/collabs/requests/:id/cancel", requireAuth, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(422).json({ success: false, message: "Valid request ID is required" });
    }
    const result = db.prepare(
      `UPDATE collaboration_requests SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND sender_id = ? AND status = 'pending'`
    ).run(id, req.user.id);
    if (result.changes !== 1) {
      return res.status(404).json({ success: false, message: "Pending sent request not found" });
    }
    return res.json({ success: true, message: "Collaboration request cancelled" });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
