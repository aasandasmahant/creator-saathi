
'use strict';

const express = require('express');
const router = express.Router();
const { db } = require('../config/database');
const authRoutes = require('./auth');
const adminRoutes = require('./admin');
const collabRoutes = require('./collabs');

router.use('/auth', authRoutes);
router.use('/admin', adminRoutes);
router.use('/', collabRoutes);

const requiredTables = ["users","creator_profiles","posts","follows","comments","payments","referrals","admin_audit_logs","collaboration_requests"];

function databaseStatus() {
  db.prepare('SELECT 1').get();

  const tables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table'"
  ).all().map(row => row.name);

  const missing = requiredTables.filter(
    name => !tables.includes(name)
  );

  const integrity = db.prepare(
    'PRAGMA integrity_check'
  ).get().integrity_check;

  return {
    connected: true,
    integrity,
    tablesCount: tables.length,
    requiredTablesCount: requiredTables.length,
    missingTables: missing,
    status:
      integrity === 'ok' && missing.length === 0
        ? 'healthy'
        : 'degraded'
  };
}

router.get('/health', (req, res) => {
  try {
    const database = databaseStatus();
    const success = database.status === 'healthy';

    res.status(success ? 200 : 503).json({
      success,
      application: 'Creator Saathi',
      status: success ? 'running' : 'degraded',
      database,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({
      success: false,
      application: 'Creator Saathi',
      status: 'database_error'
    });
  }
});

router.get('/database/status', (req, res) => {
  try {
    const database = databaseStatus();

    res.status(database.status === 'healthy' ? 200 : 503).json({
      success: database.status === 'healthy',
      application: 'Creator Saathi',
      database
    });
  } catch (error) {
    res.status(503).json({
      success: false,
      error: 'Database status unavailable'
    });
  }
});

module.exports = router;
