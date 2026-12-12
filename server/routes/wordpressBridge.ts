import crypto from 'crypto';
import { Router } from 'express';
import { db, logAudit } from '../db.ts';
import { authenticate, requireRoles } from '../security.ts';

export const wordpressBridgeRouter = Router();

wordpressBridgeRouter.get('/wp-bridge/manifest', (_req, res) => {
  res.json({
    platform: 'KRR GLOBAL',
    wordpressPackagesVersion: '2.0.0',
    supportedModes: ['bridge', 'wordpress_native'],
    endpoints: {
      health: '/api/health',
      publicPortal: '/api/public/saas-portal',
      publicSchools: '/api/public/schools',
      publicSchoolDetail: '/api/public/schools/:slug',
      verifyReceipt: '/api/public/verify-receipt/:code',
      verifyReportCard: '/api/public/verify-report-card/:code',
      schoolApplications: '/api/public/school-applications',
      exportSnapshot: '/api/wp-bridge/export-snapshot',
    },
  });
});

wordpressBridgeRouter.post(
  '/wp-bridge/verify-connection',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const wpUrl = String(req.body?.wordpressUrl || '').trim();
    logAudit({
      schoolId: null,
      actorUserId: req.user!.id,
      entityType: 'wordpress_bridge',
      entityId: wpUrl || 'wp-client',
      action: 'WORDPRESS_BRIDGE_HANDSHAKE_VERIFIED',
      details: { wordpressUrl: wpUrl },
      ipAddress: req.ip,
    });
    res.json({
      ok: true,
      mode: 'bridge',
      actorEmail: req.user!.email,
      checkedAt: new Date().toISOString(),
    });
  }
);

/**
 * Non-destructive read-only snapshot export for Super Administrators migrating or syncing to WordPress.
 * Preserves school IDs, user IDs, scrypt password hashes, receipt numbers, and verification codes.
 */
wordpressBridgeRouter.get(
  '/wp-bridge/export-snapshot',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const schools = db.prepare(`SELECT * FROM schools ORDER BY id ASC`).all();
    const users = db
      .prepare(
        `SELECT id, school_id, full_name, email, phone, password_hash, role, language, is_active, created_at
         FROM users ORDER BY id ASC`
      )
      .all();
    const students = db.prepare(`SELECT * FROM students ORDER BY id ASC`).all();
    const officialReceipts = db.prepare(`SELECT * FROM official_receipts ORDER BY id ASC`).all();
    const classes = db.prepare(`SELECT * FROM classes ORDER BY id ASC`).all();
    const subjects = db.prepare(`SELECT * FROM subjects ORDER BY id ASC`).all();

    const payload = {
      exportedAt: new Date().toISOString(),
      sourceProvider: 'sqlite',
      nonDestructive: true,
      counts: {
        schools: schools.length,
        users: users.length,
        students: students.length,
        official_receipts: officialReceipts.length,
        classes: classes.length,
        subjects: subjects.length,
      },
      schools,
      users,
      students,
      official_receipts: officialReceipts,
      classes,
      subjects,
    };

    const digest = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');

    logAudit({
      schoolId: null,
      actorUserId: req.user!.id,
      entityType: 'wordpress_bridge',
      entityId: digest.slice(0, 16),
      action: 'NON_DESTRUCTIVE_WP_SNAPSHOT_EXPORTED',
      details: payload.counts,
      ipAddress: req.ip,
    });

    res.json({ sha256: digest, ...payload });
  }
);
