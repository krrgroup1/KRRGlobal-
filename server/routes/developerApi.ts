import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import fs from 'fs';
import multer from 'multer';
import { db, DEV_PROOFS_DIR, logAudit } from '../db.ts';
import {
  authenticate,
  escapeHtml,
  hashPassword,
  hashToken,
  rateLimit,
  requireRoles,
  resolveSafePrivatePath,
  validateUploadedFile,
  verifyPassword,
} from '../security.ts';
import { sendEmailNotification } from '../services/notificationService.ts';
import { getPlatformSettings, parseJsonSafe } from '../services/saasService.ts';

export const developerApiRouter = Router();

const uploadDevProof = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

export const DEVELOPER_API_SCOPES = [
  { key: 'usage:read', label: 'Account Quota & Usage Telemetry' },
  { key: 'schools:read', label: 'Partner Schools Directory' },
  { key: 'academics:read', label: 'Classes, Trades, Streams & Subjects' },
  { key: 'fees:read', label: 'Published Fee Schedules & Mobile Money Accounts' },
  { key: 'verify:read', label: 'Official Receipt & Report Card Verification' },
  { key: 'admissions:write', label: 'Programmatic Student Admissions Submission' },
] as const;

type DeveloperScope = (typeof DEVELOPER_API_SCOPES)[number]['key'];

interface DeveloperAccountRow {
  id: number;
  full_name: string;
  company_name: string;
  email: string;
  phone: string;
  website_url: string;
  intended_use_case: string;
  status: 'ACTIVE' | 'SUSPENDED';
  created_at: string;
}

interface DeveloperApiContext {
  keyId: number;
  developerId: number;
  subscriptionId: number;
  schoolId: number | null;
  scopes: string[];
  rateLimitPerMinute: number;
  monthlyQuota: number;
  requestsUsedMonth: number;
}

declare global {
  namespace Express {
    interface Request {
      developer?: DeveloperAccountRow;
      apiKeyCtx?: DeveloperApiContext;
    }
  }
}

function generateRawApiKey(): { rawKey: string; keyPrefix: string; keyHash: string } {
  const prefixHex = crypto.randomBytes(4).toString('hex');
  const secretHex = crypto.randomBytes(20).toString('hex');
  const rawKey = `krr_live_${prefixHex}_${secretHex}`;
  const keyPrefix = `krr_live_${prefixHex}`;
  return { rawKey, keyPrefix, keyHash: hashToken(rawKey) };
}

function generateDevOrderNumber(): string {
  return `DEV-ORD-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function createDeveloperSession(developerId: number, ip: string, userAgent: string): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO developer_sessions (token_hash, developer_id, expires_at, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?)`
  ).run(tokenHash, developerId, expiresAt, ip, userAgent.slice(0, 250));
  return { token, expiresAt };
}

function authenticateDeveloper(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Developer authentication required.' });
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Invalid developer session token.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT da.id, da.full_name, da.company_name, da.email, da.phone, da.website_url,
              da.intended_use_case, da.status, da.created_at, ds.expires_at
       FROM developer_sessions ds
       JOIN developer_accounts da ON da.id = ds.developer_id
       WHERE ds.token_hash = ?`
    )
    .get(hashToken(token)) as (DeveloperAccountRow & { expires_at: string }) | undefined;

  if (!row || row.status !== 'ACTIVE') {
    res.status(401).json({ error: 'Developer session expired or account suspended.' });
    return;
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM developer_sessions WHERE token_hash = ?`).run(hashToken(token));
    res.status(401).json({ error: 'Developer session expired. Please sign in again.' });
    return;
  }

  req.developer = {
    id: row.id,
    full_name: row.full_name,
    company_name: row.company_name,
    email: row.email,
    phone: row.phone,
    website_url: row.website_url,
    intended_use_case: row.intended_use_case,
    status: row.status,
    created_at: row.created_at,
  };
  next();
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  if (!rawUrl.trim()) return true;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// Per-API-key in-memory sliding minute rate limiter
const keyMinuteBuckets = new Map<number, { count: number; resetAt: number }>();

function authenticateDeveloperApiKey(requiredScope: DeveloperScope) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startedAt = Date.now();
    const xApiKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const bearerKey = authHeader.startsWith('Bearer krr_live_') ? authHeader.slice(7).trim() : '';
    const rawKey = xApiKey || bearerKey;

    if (!rawKey || !rawKey.startsWith('krr_live_')) {
      res.status(401).json({
        error: 'Valid API key required via X-API-Key header or Authorization: Bearer krr_live_... header.',
      });
      return;
    }

    const row = db
      .prepare(
        `SELECT k.id AS key_id, k.developer_id, k.subscription_id, k.school_id, k.scopes_json,
                k.allowed_ips, k.status AS key_status,
                s.status AS sub_status, s.expires_at, s.monthly_request_quota, s.rate_limit_per_minute,
                s.requests_used_month, s.quota_reset_at,
                d.status AS dev_status
         FROM developer_api_keys k
         JOIN developer_api_subscriptions s ON s.id = k.subscription_id
         JOIN developer_accounts d ON d.id = k.developer_id
         WHERE k.key_hash = ?`
      )
      .get(hashToken(rawKey)) as
      | {
          key_id: number;
          developer_id: number;
          subscription_id: number;
          school_id: number | null;
          scopes_json: string;
          allowed_ips: string;
          key_status: string;
          sub_status: string;
          expires_at: string;
          monthly_request_quota: number;
          rate_limit_per_minute: number;
          requests_used_month: number;
          quota_reset_at: string;
          dev_status: string;
        }
      | undefined;

    if (!row || row.key_status !== 'ACTIVE' || row.dev_status !== 'ACTIVE') {
      res.status(401).json({ error: 'API key is invalid, revoked, or account suspended.' });
      return;
    }

    if (row.sub_status !== 'ACTIVE' || new Date(row.expires_at).getTime() < Date.now()) {
      res.status(402).json({ error: 'API subscription has expired or is inactive. Please renew your developer plan.' });
      return;
    }

    if (row.allowed_ips.trim()) {
      const allowedList = row.allowed_ips
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const reqIp = (req.ip || '').replace(/^::ffff:/, '');
      if (allowedList.length > 0 && !allowedList.includes(reqIp) && !allowedList.includes(req.ip || '')) {
        res.status(403).json({ error: 'Client IP address is not in this API key allowlist.' });
        return;
      }
    }

    // Reset monthly counter automatically if billing window rolled over
    let usedMonth = Number(row.requests_used_month || 0);
    if (new Date(row.quota_reset_at).getTime() <= Date.now()) {
      const nextReset = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      db.prepare(`UPDATE developer_api_subscriptions SET requests_used_month = 0, quota_reset_at = ? WHERE id = ?`).run(
        nextReset,
        row.subscription_id
      );
      usedMonth = 0;
    }

    const monthlyQuota = Number(row.monthly_request_quota || 25000);
    if (usedMonth >= monthlyQuota) {
      res.setHeader('X-Quota-Limit', String(monthlyQuota));
      res.setHeader('X-Quota-Remaining', '0');
      res.status(429).json({ error: 'Monthly API request quota exceeded for your current plan.' });
      return;
    }

    // Per-minute rate check
    const rateCap = Math.max(10, Number(row.rate_limit_per_minute || 60));
    const now = Date.now();
    const bucket = keyMinuteBuckets.get(row.key_id);
    let currentMinCount = 1;
    if (!bucket || bucket.resetAt <= now) {
      keyMinuteBuckets.set(row.key_id, { count: 1, resetAt: now + 60_000 });
    } else if (bucket.count >= rateCap) {
      res.setHeader('X-RateLimit-Limit', String(rateCap));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.status(429).json({ error: 'Per-minute API rate limit exceeded. Slow down requests or upgrade plan.' });
      return;
    } else {
      bucket.count += 1;
      currentMinCount = bucket.count;
    }

    const scopes = parseJsonSafe<string[]>(row.scopes_json, []);
    if (!scopes.includes(requiredScope)) {
      res.status(403).json({
        error: `Missing required API scope '${requiredScope}'. Authorized scopes: ${scopes.join(', ')}`,
      });
      return;
    }

    res.setHeader('X-RateLimit-Limit', String(rateCap));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, rateCap - currentMinCount)));
    res.setHeader('X-Quota-Limit', String(monthlyQuota));
    res.setHeader('X-Quota-Remaining', String(Math.max(0, monthlyQuota - (usedMonth + 1))));

    req.apiKeyCtx = {
      keyId: row.key_id,
      developerId: row.developer_id,
      subscriptionId: row.subscription_id,
      schoolId: row.school_id,
      scopes,
      rateLimitPerMinute: rateCap,
      monthlyQuota,
      requestsUsedMonth: usedMonth + 1,
    };

    res.on('finish', () => {
      try {
        const latency = Math.max(1, Date.now() - startedAt);
        db.prepare(
          `UPDATE developer_api_subscriptions SET requests_used_month = requests_used_month + 1 WHERE id = ?`
        ).run(row.subscription_id);
        db.prepare(
          `UPDATE developer_api_keys SET total_requests = total_requests + 1, last_used_at = datetime('now') WHERE id = ?`
        ).run(row.key_id);
        db.prepare(
          `INSERT INTO developer_api_usage_logs (api_key_id, developer_id, endpoint, method, status_code, latency_ms, ip_address)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          row.key_id,
          row.developer_id,
          req.originalUrl.split('?')[0].slice(0, 250),
          req.method,
          res.statusCode,
          latency,
          (req.ip || '').slice(0, 60)
        );
      } catch {
        // telemetry write failure should never crash response lifecycle
      }
    });

    next();
  };
}

// ===========================================================================
// 1. PUBLIC DEVELOPER API CATALOG & OPENAPI 3.1 SPECIFICATION
// ===========================================================================

developerApiRouter.get('/public/developer-api/catalog', (req, res) => {
  const settings = getPlatformSettings();
  const plans = db
    .prepare(`SELECT * FROM developer_api_plans WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`)
    .all() as Array<Record<string, unknown>>;

  const baseUrl =
    settings.canonical_base_url?.replace(/\/$/, '') ||
    process.env.APP_URL?.replace(/\/$/, '') ||
    `${req.protocol}://${req.get('host')}`;

  res.json({
    baseUrl,
    openApiUrl: `${baseUrl}/api/v1/openapi.json`,
    scopes: DEVELOPER_API_SCOPES,
    paymentChannels: {
      mtn_momo_enabled: Boolean(settings.mtn_momo_enabled),
      mtn_momo_number: settings.mtn_momo_enabled ? settings.mtn_momo_number : '',
      mtn_momo_account_name: settings.mtn_momo_enabled ? settings.mtn_momo_account_name : '',
      mtn_momo_instructions: settings.mtn_momo_enabled ? settings.mtn_momo_instructions : '',
      orange_money_enabled: Boolean(settings.orange_money_enabled),
      orange_money_number: settings.orange_money_enabled ? settings.orange_money_number : '',
      orange_money_account_name: settings.orange_money_enabled ? settings.orange_money_account_name : '',
      orange_money_instructions: settings.orange_money_enabled ? settings.orange_money_instructions : '',
      support_email: settings.support_email,
    },
    plans: plans.map((p) => ({
      ...p,
      allowed_scopes: parseJsonSafe<string[]>(String(p.allowed_scopes_json || '[]'), []),
      features: parseJsonSafe<string[]>(String(p.features_json || '[]'), []),
      is_featured: Boolean(p.is_featured),
      is_active: Boolean(p.is_active),
    })),
    endpoints: [
      {
        method: 'GET',
        path: '/api/v1/account/usage',
        scope: 'usage:read',
        summary: 'Check active API subscription limits, remaining monthly quota, and key scopes.',
      },
      {
        method: 'GET',
        path: '/api/v1/schools',
        scope: 'schools:read',
        summary: 'List active KRR GLOBAL schools accessible to your API key.',
      },
      {
        method: 'GET',
        path: '/api/v1/schools/{slug}/structure',
        scope: 'academics:read',
        summary: 'Retrieve education systems, classes (Year 1–7, Form 1–Upper Sixth, Francophone), technical trades, streams, and subjects.',
      },
      {
        method: 'GET',
        path: '/api/v1/schools/{slug}/fee-schedule',
        scope: 'fees:read',
        summary: 'Retrieve published class fee structures and active Mobile Money receiving instructions.',
      },
      {
        method: 'GET',
        path: '/api/v1/verify/receipt/{code}',
        scope: 'verify:read',
        summary: 'Verify authenticity of an official KRR GLOBAL tuition receipt code.',
      },
      {
        method: 'GET',
        path: '/api/v1/verify/report-card/{code}',
        scope: 'verify:read',
        summary: 'Verify authenticity and cryptographic snapshot hash of an official digital report card.',
      },
      {
        method: 'POST',
        path: '/api/v1/admissions',
        scope: 'admissions:write',
        summary: 'Submit an online admission application for a student into a partner school.',
      },
    ],
  });
});

developerApiRouter.get('/v1/openapi.json', (req, res) => {
  const settings = getPlatformSettings();
  const baseUrl =
    settings.canonical_base_url?.replace(/\/$/, '') ||
    process.env.APP_URL?.replace(/\/$/, '') ||
    `${req.protocol}://${req.get('host')}`;

  res.json({
    openapi: '3.1.0',
    info: {
      title: `${settings.platform_name || 'KRR GLOBAL'} Commercial Developer API`,
      version: '1.0.0',
      description:
        'Commercial multi-tenant REST API for school registration, Anglophone & Francophone academic structures, fee schedules, and QR receipt/report-card anti-fraud verification.',
      contact: {
        email: settings.support_email || 'support@krrglobal.com',
      },
    },
    servers: [{ url: baseUrl }],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'Commercial API key formatted as krr_live_<prefix>_<secret>. Also accepted via Authorization: Bearer.',
        },
      },
    },
    security: [{ ApiKeyAuth: [] }],
    paths: {
      '/api/v1/account/usage': {
        get: {
          summary: 'Inspect API key quota & usage',
          responses: { '200': { description: 'Current quota and subscription metadata' } },
        },
      },
      '/api/v1/schools': {
        get: {
          summary: 'List active schools',
          responses: { '200': { description: 'Array of active schools' } },
        },
      },
      '/api/v1/schools/{slug}/structure': {
        get: {
          summary: 'Get academic structure, classes, trades & subjects',
          parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'School classes, pathways, trades, streams, subjects' } },
        },
      },
      '/api/v1/schools/{slug}/fee-schedule': {
        get: {
          summary: 'Get published fee schedule & Mobile Money instructions',
          parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Published fee schedule snapshot' } },
        },
      },
      '/api/v1/verify/receipt/{code}': {
        get: {
          summary: 'Verify official tuition receipt',
          parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Receipt verification outcome' } },
        },
      },
      '/api/v1/verify/report-card/{code}': {
        get: {
          summary: 'Verify official digital report card',
          parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Report card verification outcome' } },
        },
      },
      '/api/v1/admissions': {
        post: {
          summary: 'Submit student admission application programmatically',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['schoolSlug', 'studentFullName', 'parentFullName', 'parentEmail', 'parentPhone'],
                  properties: {
                    schoolSlug: { type: 'string' },
                    studentFullName: { type: 'string' },
                    dateOfBirth: { type: 'string' },
                    gender: { type: 'string' },
                    requestedClassId: { type: 'integer' },
                    parentFullName: { type: 'string' },
                    parentEmail: { type: 'string' },
                    parentPhone: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Admission application submitted' } },
        },
      },
    },
  });
});

// ===========================================================================
// 2. DEVELOPER ACCOUNT AUTHENTICATION, BILLING ORDERS & API KEY LIFECYCLE
// ===========================================================================

developerApiRouter.post('/developer/register', rateLimit(15, 60_000), (req, res) => {
  const { fullName, companyName, email, phone, password, websiteUrl, intendedUseCase } = req.body ?? {};
  if (!fullName || !email || !password || String(password).length < 8) {
    res.status(400).json({ error: 'Full name, valid email, and password (minimum 8 characters) are required.' });
    return;
  }

  const cleanEmail = String(email).trim().toLowerCase();
  const exists = db.prepare(`SELECT id FROM developer_accounts WHERE email = ?`).get(cleanEmail);
  if (exists) {
    res.status(409).json({ error: 'A developer account with this email already exists.' });
    return;
  }

  const insert = db
    .prepare(
      `INSERT INTO developer_accounts (full_name, company_name, email, phone, password_hash, website_url, intended_use_case, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`
    )
    .run(
      String(fullName).trim(),
      String(companyName || '').trim(),
      cleanEmail,
      String(phone || '').trim(),
      hashPassword(String(password)),
      String(websiteUrl || '').trim(),
      String(intendedUseCase || '').trim()
    );

  const developerId = Number(insert.lastInsertRowid);
  const { token, expiresAt } = createDeveloperSession(developerId, req.ip || '', req.get('user-agent') || '');
  const developer = db
    .prepare(
      `SELECT id, full_name, company_name, email, phone, website_url, intended_use_case, status, created_at
       FROM developer_accounts WHERE id = ?`
    )
    .get(developerId);

  logAudit({
    schoolId: null,
    actorUserId: null,
    entityType: 'developer_account',
    entityId: developerId,
    action: 'DEVELOPER_REGISTERED',
    details: { email: cleanEmail },
    ipAddress: req.ip,
  });

  res.status(201).json({ token, expiresAt, developer });
});

developerApiRouter.post('/developer/login', rateLimit(20, 60_000), (req, res) => {
  const { email, password } = req.body ?? {};
  if (!email || !password) {
    res.status(400).json({ error: 'Developer email and password are required.' });
    return;
  }
  const cleanEmail = String(email).trim().toLowerCase();
  const row = db
    .prepare(`SELECT * FROM developer_accounts WHERE email = ?`)
    .get(cleanEmail) as (DeveloperAccountRow & { password_hash: string }) | undefined;

  if (!row || !verifyPassword(String(password), row.password_hash)) {
    res.status(401).json({ error: 'Invalid developer email or password.' });
    return;
  }
  if (row.status !== 'ACTIVE') {
    res.status(403).json({ error: 'Developer account is currently suspended.' });
    return;
  }

  const { token, expiresAt } = createDeveloperSession(row.id, req.ip || '', req.get('user-agent') || '');
  res.json({
    token,
    expiresAt,
    developer: {
      id: row.id,
      full_name: row.full_name,
      company_name: row.company_name,
      email: row.email,
      phone: row.phone,
      website_url: row.website_url,
      intended_use_case: row.intended_use_case,
      status: row.status,
      created_at: row.created_at,
    },
  });
});

developerApiRouter.post('/developer/logout', authenticateDeveloper, (req, res) => {
  const token = req.headers.authorization?.slice(7).trim();
  if (token) {
    db.prepare(`DELETE FROM developer_sessions WHERE token_hash = ?`).run(hashToken(token));
  }
  res.json({ ok: true });
});

developerApiRouter.get('/developer/dashboard', authenticateDeveloper, (req, res) => {
  const devId = req.developer!.id;
  const subscriptions = db
    .prepare(
      `SELECT s.*, p.code AS plan_code, p.name_en AS plan_name, p.billing_period, p.price, p.currency
       FROM developer_api_subscriptions s
       JOIN developer_api_plans p ON p.id = s.plan_id
       WHERE s.developer_id = ?
       ORDER BY s.created_at DESC`
    )
    .all(devId) as Array<Record<string, unknown>>;

  const orders = db
    .prepare(
      `SELECT o.*, p.name_en AS plan_name, p.code AS plan_code
       FROM developer_api_orders o
       JOIN developer_api_plans p ON p.id = o.plan_id
       WHERE o.developer_id = ?
       ORDER BY o.created_at DESC`
    )
    .all(devId);

  const keys = db
    .prepare(
      `SELECT k.id, k.subscription_id, k.school_id, k.key_name, k.key_prefix, k.scopes_json,
              k.allowed_ips, k.webhook_url, k.status, k.last_used_at, k.total_requests, k.created_at, k.revoked_at,
              p.name_en AS plan_name
       FROM developer_api_keys k
       JOIN developer_api_subscriptions s ON s.id = k.subscription_id
       JOIN developer_api_plans p ON p.id = s.plan_id
       WHERE k.developer_id = ?
       ORDER BY k.created_at DESC`
    )
    .all(devId) as Array<Record<string, unknown>>;

  const recentUsage = db
    .prepare(
      `SELECT l.*, k.key_prefix, k.key_name
       FROM developer_api_usage_logs l
       JOIN developer_api_keys k ON k.id = l.api_key_id
       WHERE l.developer_id = ?
       ORDER BY l.id DESC
       LIMIT 30`
    )
    .all(devId);

  res.json({
    developer: req.developer,
    subscriptions: subscriptions.map((s) => ({
      ...s,
      allowed_scopes: parseJsonSafe<string[]>(String(s.allowed_scopes_json || '[]'), []),
    })),
    orders,
    keys: keys.map((k) => ({
      ...k,
      scopes: parseJsonSafe<string[]>(String(k.scopes_json || '[]'), []),
      masked_key: `${String(k.key_prefix)}_••••••••••••••••`,
    })),
    recentUsage,
  });
});

developerApiRouter.post(
  '/developer/orders',
  authenticateDeveloper,
  rateLimit(15, 60_000),
  uploadDevProof.single('proofFile'),
  async (req, res) => {
    const { planId, paymentMethod, transactionRef, senderNumber, paymentDate, notes, schoolId } = req.body ?? {};
    const plan = db
      .prepare(`SELECT * FROM developer_api_plans WHERE id = ? AND is_active = 1`)
      .get(Number(planId)) as Record<string, unknown> | undefined;

    if (!plan) {
      res.status(404).json({ error: 'Selected developer API plan not found or inactive.' });
      return;
    }

    const method = paymentMethod === 'ORANGE_MONEY' ? 'ORANGE_MONEY' : 'MTN_MOMO';
    const cleanTxRef = String(transactionRef || '').trim();
    if (!cleanTxRef) {
      res.status(400).json({ error: 'Mobile Money transaction reference is required.' });
      return;
    }

    const dup = db
      .prepare(
        `SELECT id FROM developer_api_orders
         WHERE payment_method = ? AND transaction_ref = ? AND status IN ('PAYMENT_UNDER_REVIEW', 'APPROVED')`
      )
      .get(method, cleanTxRef);
    if (dup) {
      res.status(409).json({ error: 'This Mobile Money transaction reference has already been submitted.' });
      return;
    }

    let proofStored = '';
    let proofOriginal = '';
    let proofMime = '';
    let proofSize = 0;
    let proofSha = '';

    if (req.file) {
      const check = validateUploadedFile(req.file.buffer, req.file.originalname, req.file.mimetype);
      if (!check.valid) {
        res.status(400).json({ error: check.error || 'Invalid payment proof file.' });
        return;
      }
      proofStored = `dev_proof_${req.developer!.id}_${crypto.randomBytes(10).toString('hex')}${check.ext}`;
      proofOriginal = req.file.originalname;
      proofMime = check.detectedMime;
      proofSize = req.file.buffer.length;
      proofSha = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
      fs.writeFileSync(resolveSafePrivatePath(DEV_PROOFS_DIR, proofStored), req.file.buffer);
    }

    const orderNumber = generateDevOrderNumber();
    const targetSchoolId = schoolId ? Number(schoolId) : null;
    const result = db
      .prepare(
        `INSERT INTO developer_api_orders (
          order_number, developer_id, plan_id, school_id, billing_period, amount, currency,
          payment_method, transaction_ref, sender_number, payment_date,
          proof_stored_filename, proof_original_filename, proof_mime_type, proof_size_bytes, proof_sha256,
          notes, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PAYMENT_UNDER_REVIEW')`
      )
      .run(
        orderNumber,
        req.developer!.id,
        Number(plan.id),
        targetSchoolId,
        String(plan.billing_period),
        Number(plan.price),
        String(plan.currency),
        method,
        cleanTxRef,
        String(senderNumber || '').trim(),
        String(paymentDate || new Date().toISOString().slice(0, 10)).trim(),
        proofStored,
        proofOriginal,
        proofMime,
        proofSize,
        proofSha,
        String(notes || '').trim()
      );

    const orderId = Number(result.lastInsertRowid);
    logAudit({
      schoolId: null,
      actorUserId: null,
      entityType: 'developer_api_order',
      entityId: orderId,
      action: 'DEVELOPER_API_ORDER_SUBMITTED',
      details: { orderNumber, developerId: req.developer!.id, planCode: plan.code, method },
      ipAddress: req.ip,
    });

    const settings = getPlatformSettings();
    const alertEmail = settings.payment_alert_email || settings.support_email;
    if (alertEmail) {
      await sendEmailNotification({
        schoolId: null,
        to: alertEmail,
        subject: `[${settings.platform_name}] New Developer API Purchase Order – ${orderNumber}`,
        category: 'DEV_API_ORDER_SUBMITTED',
        html: `<p>Developer <strong>${escapeHtml(req.developer!.full_name)}</strong> (${escapeHtml(req.developer!.email)}) submitted order <strong>${escapeHtml(orderNumber)}</strong> for plan <strong>${escapeHtml(plan.name_en)}</strong> (${escapeHtml(plan.price)} ${escapeHtml(plan.currency)} via ${escapeHtml(method)}, Tx Ref: ${escapeHtml(cleanTxRef)}).</p>`,
      });
    }

    res.status(201).json({
      id: orderId,
      orderNumber,
      status: 'PAYMENT_UNDER_REVIEW',
    });
  }
);

developerApiRouter.post('/developer/keys', authenticateDeveloper, (req, res) => {
  const { subscriptionId, keyName, scopes, allowedIps, webhookUrl, schoolId } = req.body ?? {};
  if (!subscriptionId || !keyName || !String(keyName).trim()) {
    res.status(400).json({ error: 'Active subscription ID and API key label are required.' });
    return;
  }

  const sub = db
    .prepare(
      `SELECT * FROM developer_api_subscriptions
       WHERE id = ? AND developer_id = ? AND status = 'ACTIVE'`
    )
    .get(Number(subscriptionId), req.developer!.id) as Record<string, unknown> | undefined;

  if (!sub || new Date(String(sub.expires_at)).getTime() < Date.now()) {
    res.status(403).json({ error: 'Active non-expired API subscription required to create API keys.' });
    return;
  }

  const activeKeyCount = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM developer_api_keys WHERE subscription_id = ? AND status = 'ACTIVE'`)
      .get(Number(sub.id)) as { cnt: number }
  ).cnt;

  if (activeKeyCount >= Number(sub.max_api_keys || 2)) {
    res.status(403).json({
      error: `API key quota reached (${sub.max_api_keys} active keys max on this plan). Revoke an existing key or upgrade.`,
    });
    return;
  }

  const cleanWebhook = String(webhookUrl || '').trim();
  if (!isSafeWebhookUrl(cleanWebhook)) {
    res.status(400).json({ error: 'Webhook URL must be a valid public HTTP/HTTPS URL.' });
    return;
  }

  const allowedSubScopes = parseJsonSafe<string[]>(String(sub.allowed_scopes_json || '[]'), []);
  const requestedScopes = Array.isArray(scopes) && scopes.length > 0 ? scopes.map(String) : allowedSubScopes;
  const grantedScopes = requestedScopes.filter((s) => allowedSubScopes.includes(s));
  if (grantedScopes.length === 0) {
    res.status(400).json({ error: 'Select at least one scope permitted by your API subscription.' });
    return;
  }

  const { rawKey, keyPrefix, keyHash } = generateRawApiKey();
  const webhookSecret = cleanWebhook ? `whsec_${crypto.randomBytes(16).toString('hex')}` : '';
  const pinnedSchoolId = sub.school_id ? Number(sub.school_id) : schoolId ? Number(schoolId) : null;

  const ins = db
    .prepare(
      `INSERT INTO developer_api_keys (
        developer_id, subscription_id, school_id, key_name, key_prefix, key_hash,
        scopes_json, allowed_ips, webhook_url, webhook_secret_hash, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`
    )
    .run(
      req.developer!.id,
      Number(sub.id),
      pinnedSchoolId,
      String(keyName).trim().slice(0, 120),
      keyPrefix,
      keyHash,
      JSON.stringify(grantedScopes),
      String(allowedIps || '').trim(),
      cleanWebhook,
      webhookSecret ? hashToken(webhookSecret) : ''
    );

  res.status(201).json({
    id: Number(ins.lastInsertRowid),
    keyName: String(keyName).trim(),
    keyPrefix,
    apiKey: rawKey,
    webhookSecret: webhookSecret || undefined,
    scopes: grantedScopes,
    notice: 'Store this API key securely now. For security, the full key cannot be shown again.',
  });
});

developerApiRouter.post('/developer/keys/:id/rotate', authenticateDeveloper, (req, res) => {
  const keyId = Number(req.params.id);
  const existing = db
    .prepare(
      `SELECT k.*, s.status AS sub_status, s.expires_at
       FROM developer_api_keys k
       JOIN developer_api_subscriptions s ON s.id = k.subscription_id
       WHERE k.id = ? AND k.developer_id = ?`
    )
    .get(keyId, req.developer!.id) as Record<string, unknown> | undefined;

  if (!existing || existing.status !== 'ACTIVE' || existing.sub_status !== 'ACTIVE') {
    res.status(404).json({ error: 'Active API key not found for rotation.' });
    return;
  }

  const { rawKey, keyPrefix, keyHash } = generateRawApiKey();
  db.prepare(`UPDATE developer_api_keys SET key_prefix = ?, key_hash = ? WHERE id = ?`).run(keyPrefix, keyHash, keyId);

  res.json({
    id: keyId,
    keyPrefix,
    apiKey: rawKey,
    notice: 'Previous API key secret is now invalidated. Save your rotated key securely.',
  });
});

developerApiRouter.post('/developer/keys/:id/revoke', authenticateDeveloper, (req, res) => {
  const keyId = Number(req.params.id);
  const existing = db
    .prepare(`SELECT id FROM developer_api_keys WHERE id = ? AND developer_id = ?`)
    .get(keyId, req.developer!.id);
  if (!existing) {
    res.status(404).json({ error: 'API key not found.' });
    return;
  }
  db.prepare(`UPDATE developer_api_keys SET status = 'REVOKED', revoked_at = datetime('now') WHERE id = ?`).run(keyId);
  res.json({ ok: true });
});

// ===========================================================================
// 3. SUPER ADMIN COMMERCIAL API MARKETPLACE MANAGEMENT
// ===========================================================================

developerApiRouter.get(
  '/saas/developer-api/overview',
  authenticate,
  requireRoles('platform_super_admin'),
  (_req, res) => {
    const plans = db.prepare(`SELECT * FROM developer_api_plans ORDER BY sort_order ASC, id ASC`).all() as Array<
      Record<string, unknown>
    >;
    const developers = db
      .prepare(
        `SELECT id, full_name, company_name, email, phone, website_url, intended_use_case, status, created_at
         FROM developer_accounts ORDER BY created_at DESC`
      )
      .all();
    const orders = db
      .prepare(
        `SELECT o.*, d.full_name AS developer_name, d.email AS developer_email, d.company_name,
                p.name_en AS plan_name, p.code AS plan_code
         FROM developer_api_orders o
         JOIN developer_accounts d ON d.id = o.developer_id
         JOIN developer_api_plans p ON p.id = o.plan_id
         ORDER BY o.created_at DESC`
      )
      .all();
    const keys = db
      .prepare(
        `SELECT k.id, k.developer_id, k.subscription_id, k.school_id, k.key_name, k.key_prefix, k.scopes_json,
                k.status, k.last_used_at, k.total_requests, k.created_at,
                d.full_name AS developer_name, d.email AS developer_email,
                p.name_en AS plan_name, s.expires_at, s.requests_used_month, s.monthly_request_quota
         FROM developer_api_keys k
         JOIN developer_accounts d ON d.id = k.developer_id
         JOIN developer_api_subscriptions s ON s.id = k.subscription_id
         JOIN developer_api_plans p ON p.id = s.plan_id
         ORDER BY k.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const metrics = db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM developer_accounts) AS totalDevelopers,
          (SELECT COUNT(*) FROM developer_api_orders WHERE status = 'PAYMENT_UNDER_REVIEW') AS pendingOrders,
          (SELECT COUNT(*) FROM developer_api_keys WHERE status = 'ACTIVE') AS activeKeys,
          (SELECT COALESCE(SUM(total_requests), 0) FROM developer_api_keys) AS totalApiCalls,
          (SELECT COALESCE(SUM(amount), 0) FROM developer_api_orders WHERE status = 'APPROVED') AS totalApiRevenue`
      )
      .get();

    res.json({
      metrics,
      plans: plans.map((p) => ({
        ...p,
        allowed_scopes: parseJsonSafe<string[]>(String(p.allowed_scopes_json || '[]'), []),
        features: parseJsonSafe<string[]>(String(p.features_json || '[]'), []),
        is_featured: Boolean(p.is_featured),
        is_active: Boolean(p.is_active),
      })),
      developers,
      orders,
      keys: keys.map((k) => ({
        ...k,
        scopes: parseJsonSafe<string[]>(String(k.scopes_json || '[]'), []),
      })),
    });
  }
);

developerApiRouter.post(
  '/saas/developer-api/plans',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const {
      code,
      name_en,
      name_fr,
      description_en,
      description_fr,
      billing_period,
      duration_days,
      price,
      currency,
      monthly_request_quota,
      rate_limit_per_minute,
      max_api_keys,
      allowed_scopes,
      features,
      is_featured,
      is_active,
    } = req.body ?? {};

    if (!code || !name_en) {
      res.status(400).json({ error: 'Plan code and English name are required.' });
      return;
    }

    const cleanCode = String(code).trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const ins = db
      .prepare(
        `INSERT INTO developer_api_plans (
          code, name_en, name_fr, description_en, description_fr, billing_period, duration_days,
          price, currency, monthly_request_quota, rate_limit_per_minute, max_api_keys,
          allowed_scopes_json, features_json, is_featured, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        cleanCode,
        String(name_en).trim(),
        String(name_fr || name_en).trim(),
        String(description_en || '').trim(),
        String(description_fr || '').trim(),
        ['MONTHLY', 'ANNUAL', 'LIFETIME'].includes(String(billing_period)) ? String(billing_period) : 'MONTHLY',
        Math.max(1, Number(duration_days || 30)),
        Math.max(0, Number(price || 0)),
        String(currency || 'XAF').toUpperCase(),
        Math.max(100, Number(monthly_request_quota || 25000)),
        Math.max(10, Number(rate_limit_per_minute || 60)),
        Math.max(1, Number(max_api_keys || 2)),
        JSON.stringify(Array.isArray(allowed_scopes) && allowed_scopes.length ? allowed_scopes : ['usage:read', 'schools:read', 'verify:read']),
        JSON.stringify(Array.isArray(features) ? features : []),
        is_featured ? 1 : 0,
        is_active === false ? 0 : 1
      );

    res.status(201).json({ id: Number(ins.lastInsertRowid), code: cleanCode });
  }
);

developerApiRouter.patch(
  '/saas/developer-api/plans/:id',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const planId = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM developer_api_plans WHERE id = ?`).get(planId);
    if (!existing) {
      res.status(404).json({ error: 'Developer API plan not found.' });
      return;
    }
    const body = req.body ?? {};
    db.prepare(
      `UPDATE developer_api_plans SET
        name_en = COALESCE(?, name_en),
        name_fr = COALESCE(?, name_fr),
        description_en = COALESCE(?, description_en),
        price = COALESCE(?, price),
        currency = COALESCE(?, currency),
        duration_days = COALESCE(?, duration_days),
        monthly_request_quota = COALESCE(?, monthly_request_quota),
        rate_limit_per_minute = COALESCE(?, rate_limit_per_minute),
        max_api_keys = COALESCE(?, max_api_keys),
        allowed_scopes_json = COALESCE(?, allowed_scopes_json),
        features_json = COALESCE(?, features_json),
        is_featured = COALESCE(?, is_featured),
        is_active = COALESCE(?, is_active),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      body.name_en ?? null,
      body.name_fr ?? null,
      body.description_en ?? null,
      body.price !== undefined ? Number(body.price) : null,
      body.currency ?? null,
      body.duration_days !== undefined ? Number(body.duration_days) : null,
      body.monthly_request_quota !== undefined ? Number(body.monthly_request_quota) : null,
      body.rate_limit_per_minute !== undefined ? Number(body.rate_limit_per_minute) : null,
      body.max_api_keys !== undefined ? Number(body.max_api_keys) : null,
      Array.isArray(body.allowed_scopes) ? JSON.stringify(body.allowed_scopes) : null,
      Array.isArray(body.features) ? JSON.stringify(body.features) : null,
      body.is_featured !== undefined ? (body.is_featured ? 1 : 0) : null,
      body.is_active !== undefined ? (body.is_active ? 1 : 0) : null,
      planId
    );
    res.json({ ok: true });
  }
);

developerApiRouter.get(
  '/saas/developer-api/orders/:id/proof',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const order = db
      .prepare(`SELECT proof_stored_filename, proof_mime_type FROM developer_api_orders WHERE id = ?`)
      .get(Number(req.params.id)) as { proof_stored_filename: string; proof_mime_type: string } | undefined;

    if (!order || !order.proof_stored_filename) {
      res.status(404).json({ error: 'Payment proof file not found for this order.' });
      return;
    }

    try {
      const filePath = resolveSafePrivatePath(DEV_PROOFS_DIR, order.proof_stored_filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Payment proof file missing from storage.' });
        return;
      }
      res.setHeader('Content-Type', order.proof_mime_type || 'application/octet-stream');
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ error: 'Invalid proof path.' });
    }
  }
);

developerApiRouter.post(
  '/saas/developer-api/orders/:id/review',
  authenticate,
  requireRoles('platform_super_admin'),
  async (req, res) => {
    const orderId = Number(req.params.id);
    const { action, reviewNote } = req.body ?? {};
    if (!['APPROVE', 'REJECT'].includes(String(action))) {
      res.status(400).json({ error: 'Review action must be APPROVE or REJECT.' });
      return;
    }

    const order = db
      .prepare(
        `SELECT o.*, d.full_name AS dev_name, d.email AS dev_email,
                p.name_en AS plan_name, p.duration_days, p.monthly_request_quota,
                p.rate_limit_per_minute, p.max_api_keys, p.allowed_scopes_json
         FROM developer_api_orders o
         JOIN developer_accounts d ON d.id = o.developer_id
         JOIN developer_api_plans p ON p.id = o.plan_id
         WHERE o.id = ?`
      )
      .get(orderId) as Record<string, unknown> | undefined;

    if (!order) {
      res.status(404).json({ error: 'Developer API order not found.' });
      return;
    }
    if (order.status === 'APPROVED') {
      res.status(409).json({ error: 'Order has already been approved.' });
      return;
    }

    const note = String(reviewNote || '').trim();
    if (action === 'REJECT') {
      if (!note) {
        res.status(400).json({ error: 'Provide a clear rejection reason for the developer.' });
        return;
      }
      db.prepare(
        `UPDATE developer_api_orders
         SET status = 'REJECTED', reviewed_by = ?, reviewed_at = datetime('now'), review_note = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(req.user!.id, note, orderId);

      await sendEmailNotification({
        schoolId: null,
        to: String(order.dev_email),
        subject: `KRR GLOBAL Developer API Order Update – ${String(order.order_number)}`,
        category: 'DEV_API_ORDER_REJECTED',
        html: `<p>Dear ${escapeHtml(order.dev_name)},</p><p>Your API plan order <strong>${escapeHtml(order.order_number)}</strong> could not be approved. Reason: ${escapeHtml(note)}</p>`,
      });

      res.json({ ok: true, status: 'REJECTED' });
      return;
    }

    const durationDays = Math.max(1, Number(order.duration_days || 30));
    const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
    const quotaResetAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    const subscriptionId = db.transaction(() => {
      db.prepare(
        `UPDATE developer_api_orders
         SET status = 'APPROVED', reviewed_by = ?, reviewed_at = datetime('now'), review_note = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(req.user!.id, note, orderId);

      const subRes = db
        .prepare(
          `INSERT INTO developer_api_subscriptions (
            developer_id, plan_id, order_id, school_id, status, starts_at, expires_at,
            monthly_request_quota, rate_limit_per_minute, max_api_keys, allowed_scopes_json,
            requests_used_month, quota_reset_at
          ) VALUES (?, ?, ?, ?, 'ACTIVE', datetime('now'), ?, ?, ?, ?, ?, 0, ?)`
        )
        .run(
          Number(order.developer_id),
          Number(order.plan_id),
          orderId,
          order.school_id ? Number(order.school_id) : null,
          expiresAt,
          Number(order.monthly_request_quota || 25000),
          Number(order.rate_limit_per_minute || 60),
          Number(order.max_api_keys || 2),
          String(order.allowed_scopes_json || '["usage:read","schools:read","verify:read"]'),
          quotaResetAt
        );

      const subId = Number(subRes.lastInsertRowid);
      logAudit({
        schoolId: null,
        actorUserId: req.user!.id,
        entityType: 'developer_api_order',
        entityId: orderId,
        action: 'DEVELOPER_API_ORDER_APPROVED',
        details: { subscriptionId: subId, developerId: order.developer_id },
        ipAddress: req.ip,
      });
      return subId;
    })();

    await sendEmailNotification({
      schoolId: null,
      to: String(order.dev_email),
      subject: `KRR GLOBAL Developer API Activated – ${String(order.plan_name)}`,
      category: 'DEV_API_ORDER_APPROVED',
      html: `<p>Dear ${escapeHtml(order.dev_name)},</p><p>Your API license for <strong>${escapeHtml(order.plan_name)}</strong> (Order ${escapeHtml(order.order_number)}) is now <strong>ACTIVE</strong> until ${escapeHtml(expiresAt.slice(0, 10))}. Sign in to the Developer API Portal to generate your live API keys.</p>`,
    });

    res.json({ ok: true, status: 'APPROVED', subscriptionId, expiresAt });
  }
);

developerApiRouter.post(
  '/saas/developer-api/keys/:id/revoke',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const keyId = Number(req.params.id);
    db.prepare(`UPDATE developer_api_keys SET status = 'REVOKED', revoked_at = datetime('now') WHERE id = ?`).run(keyId);
    logAudit({
      schoolId: null,
      actorUserId: req.user!.id,
      entityType: 'developer_api_key',
      entityId: keyId,
      action: 'ADMIN_REVOKED_API_KEY',
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }
);

developerApiRouter.patch(
  '/saas/developer-api/developers/:id/status',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const devId = Number(req.params.id);
    const nextStatus = req.body?.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    db.prepare(`UPDATE developer_accounts SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextStatus,
      devId
    );
    if (nextStatus === 'SUSPENDED') {
      db.prepare(`DELETE FROM developer_sessions WHERE developer_id = ?`).run(devId);
    }
    res.json({ ok: true, status: nextStatus });
  }
);

// ===========================================================================
// 4. COMMERCIAL VERSIONED DEVELOPER API CONSUMPTION ROUTES (/api/v1/*)
// ===========================================================================

developerApiRouter.get('/v1/account/usage', authenticateDeveloperApiKey('usage:read'), (req, res) => {
  const ctx = req.apiKeyCtx!;
  const sub = db
    .prepare(
      `SELECT s.id, s.status, s.starts_at, s.expires_at, s.monthly_request_quota,
              s.rate_limit_per_minute, s.max_api_keys, s.requests_used_month, s.quota_reset_at,
              p.code AS plan_code, p.name_en AS plan_name
       FROM developer_api_subscriptions s
       JOIN developer_api_plans p ON p.id = s.plan_id
       WHERE s.id = ?`
    )
    .get(ctx.subscriptionId);

  res.json({
    keyId: ctx.keyId,
    scopes: ctx.scopes,
    pinnedSchoolId: ctx.schoolId,
    subscription: sub,
    quotaRemaining: Math.max(0, ctx.monthlyQuota - ctx.requestsUsedMonth),
  });
});

developerApiRouter.get('/v1/schools', authenticateDeveloperApiKey('schools:read'), (req, res) => {
  const ctx = req.apiKeyCtx!;
  if (ctx.schoolId) {
    const schools = db
      .prepare(
        `SELECT id, slug, name, slogan, country, currency, city, region, default_language, public_description
         FROM schools WHERE id = ? AND is_active = 1`
      )
      .all(ctx.schoolId);
    res.json({ schools, total: schools.length });
    return;
  }
  const schools = db
    .prepare(
      `SELECT id, slug, name, slogan, country, currency, city, region, default_language, public_description
       FROM schools WHERE is_active = 1 ORDER BY id ASC LIMIT 100`
    )
    .all();
  res.json({ schools, total: schools.length });
});

developerApiRouter.get('/v1/schools/:slug/structure', authenticateDeveloperApiKey('academics:read'), (req, res) => {
  const ctx = req.apiKeyCtx!;
  const school = db
    .prepare(`SELECT id, slug, name, country, currency, default_language FROM schools WHERE slug = ? AND is_active = 1`)
    .get(req.params.slug) as { id: number; slug: string; name: string; country: string; currency: string; default_language: string } | undefined;

  if (!school) {
    res.status(404).json({ error: 'Active school not found.' });
    return;
  }
  if (ctx.schoolId && ctx.schoolId !== school.id) {
    res.status(403).json({ error: 'API key is restricted to a different school tenant.' });
    return;
  }

  const academicYears = db
    .prepare(`SELECT id, name, start_date, end_date, is_current FROM academic_years WHERE school_id = ? ORDER BY id DESC`)
    .all(school.id);
  const systems = db
    .prepare(`SELECT id, code, name_en, name_fr, is_active FROM education_systems WHERE school_id = ? AND is_active = 1`)
    .all(school.id);
  const pathways = db
    .prepare(
      `SELECT id, system_code, pathway_type, code, name_en, name_fr
       FROM education_pathways WHERE school_id = ? AND is_active = 1`
    )
    .all(school.id);
  const classes = db
    .prepare(
      `SELECT id, name, section, education_system, pathway_type, level_order
       FROM classes WHERE school_id = ? ORDER BY level_order ASC, id ASC`
    )
    .all(school.id);
  const trades = db
    .prepare(
      `SELECT id, system_code, code, name_en, name_fr, exam_board
       FROM technical_trades WHERE school_id = ? AND is_active = 1`
    )
    .all(school.id);
  const streams = db
    .prepare(
      `SELECT id, system_code, pathway_type, stream_category, code, name_en, name_fr
       FROM education_streams WHERE school_id = ? AND is_active = 1`
    )
    .all(school.id);
  const subjects = db
    .prepare(
      `SELECT id, code, name, name_en, name_fr, coefficient, subject_type, department, default_has_practical
       FROM subjects WHERE school_id = ? AND is_active = 1`
    )
    .all(school.id);

  res.json({
    school,
    academicYears,
    systems,
    pathways,
    classes,
    trades,
    streams,
    subjects,
  });
});

developerApiRouter.get('/v1/schools/:slug/fee-schedule', authenticateDeveloperApiKey('fees:read'), (req, res) => {
  const ctx = req.apiKeyCtx!;
  const school = db
    .prepare(`SELECT id, slug, name, currency FROM schools WHERE slug = ? AND is_active = 1`)
    .get(req.params.slug) as { id: number; slug: string; name: string; currency: string } | undefined;

  if (!school) {
    res.status(404).json({ error: 'Active school not found.' });
    return;
  }
  if (ctx.schoolId && ctx.schoolId !== school.id) {
    res.status(403).json({ error: 'API key is restricted to a different school tenant.' });
    return;
  }

  const publishedSchedule = db
    .prepare(
      `SELECT sfs.id, sfs.title, sfs.version, sfs.snapshot_json, sfs.published_at, ay.name AS academic_year_name
       FROM school_fee_schedules sfs
       LEFT JOIN academic_years ay ON ay.id = sfs.academic_year_id
       WHERE sfs.school_id = ? AND sfs.status = 'PUBLISHED'
       ORDER BY sfs.version DESC LIMIT 1`
    )
    .get(school.id) as Record<string, unknown> | undefined;

  const paymentAccounts = db
    .prepare(
      `SELECT method, account_holder_name, phone_number, instructions
       FROM school_payment_accounts WHERE school_id = ? AND is_active = 1`
    )
    .all(school.id);

  res.json({
    school,
    publishedSchedule: publishedSchedule
      ? {
          id: publishedSchedule.id,
          title: publishedSchedule.title,
          version: publishedSchedule.version,
          academicYearName: publishedSchedule.academic_year_name,
          publishedAt: publishedSchedule.published_at,
          entries: parseJsonSafe<unknown[]>(String(publishedSchedule.snapshot_json || '[]'), []),
        }
      : null,
    activeMobileMoneyAccounts: paymentAccounts,
  });
});

developerApiRouter.get('/v1/verify/receipt/:code', authenticateDeveloperApiKey('verify:read'), (req, res) => {
  const ctx = req.apiKeyCtx!;
  const code = String(req.params.code || '').trim().toUpperCase();
  const row = db
    .prepare(
      `SELECT r.school_id, r.receipt_number, r.verification_code, r.amount, r.currency, r.status, r.issued_at,
              sc.name AS school_name, sc.slug AS school_slug,
              st.full_name AS student_name, st.student_reg_no
       FROM official_receipts r
       JOIN schools sc ON sc.id = r.school_id
       JOIN students st ON st.id = r.student_id
       WHERE r.verification_code = ? OR r.receipt_number = ?
       LIMIT 1`
    )
    .get(code, code) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ verified: false, error: 'Official receipt verification code not found.' });
    return;
  }
  if (ctx.schoolId && ctx.schoolId !== Number(row.school_id)) {
    res.status(403).json({ verified: false, error: 'Receipt belongs to a different school tenant.' });
    return;
  }

  res.json({
    verified: row.status === 'ISSUED',
    receipt: {
      receipt_number: row.receipt_number,
      verification_code: row.verification_code,
      amount: row.amount,
      currency: row.currency,
      status: row.status,
      issued_at: row.issued_at,
      school_name: row.school_name,
      school_slug: row.school_slug,
      student_name: row.student_name,
      student_reg_no: row.student_reg_no,
    },
  });
});

developerApiRouter.get('/v1/verify/report-card/:code', authenticateDeveloperApiKey('verify:read'), (req, res) => {
  const ctx = req.apiKeyCtx!;
  const code = String(req.params.code || '').trim().toUpperCase();
  const row = db
    .prepare(
      `SELECT rcr.school_id, rcr.verification_code, rcr.term, rcr.weighted_average, rcr.total_coefficient,
              rcr.subject_count, rcr.snapshot_hash, rcr.status, rcr.revoked_reason, rcr.issued_at,
              sc.name AS school_name, sc.slug AS school_slug,
              st.full_name AS student_name, st.student_reg_no
       FROM report_card_records rcr
       JOIN schools sc ON sc.id = rcr.school_id
       JOIN students st ON st.id = rcr.student_id
       WHERE rcr.verification_code = ?
       LIMIT 1`
    )
    .get(code) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ verified: false, error: 'Report card verification code not found in official ledger.' });
    return;
  }
  if (ctx.schoolId && ctx.schoolId !== Number(row.school_id)) {
    res.status(403).json({ verified: false, error: 'Report card belongs to a different school tenant.' });
    return;
  }

  res.json({
    verified: row.status === 'VALID',
    reportCard: {
      verification_code: row.verification_code,
      term: row.term,
      weighted_average: row.weighted_average,
      total_coefficient: row.total_coefficient,
      subject_count: row.subject_count,
      snapshot_hash: row.snapshot_hash,
      status: row.status,
      revoked_reason: row.revoked_reason,
      issued_at: row.issued_at,
      school_name: row.school_name,
      school_slug: row.school_slug,
      student_name: row.student_name,
      student_reg_no: row.student_reg_no,
    },
  });
});

developerApiRouter.post('/v1/admissions', authenticateDeveloperApiKey('admissions:write'), (req, res) => {
  const ctx = req.apiKeyCtx!;
  const {
    schoolSlug,
    studentFullName,
    dateOfBirth,
    gender,
    nationality,
    previousSchool,
    requestedClassId,
    parentFullName,
    parentEmail,
    parentPhone,
    parentPassword,
  } = req.body ?? {};

  if (!schoolSlug || !studentFullName || !parentFullName || !parentEmail || !parentPhone) {
    res.status(400).json({
      error: 'schoolSlug, studentFullName, parentFullName, parentEmail, and parentPhone are required.',
    });
    return;
  }

  const school = db
    .prepare(`SELECT id, slug, name FROM schools WHERE slug = ? AND is_active = 1`)
    .get(String(schoolSlug).trim()) as { id: number; slug: string; name: string } | undefined;

  if (!school) {
    res.status(404).json({ error: 'Target active school not found.' });
    return;
  }
  if (ctx.schoolId && ctx.schoolId !== school.id) {
    res.status(403).json({ error: 'API key is restricted to a different school tenant.' });
    return;
  }

  const cleanParentEmail = String(parentEmail).trim().toLowerCase();
  const appNumber = `APP-${school.id}-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const result = db.transaction(() => {
    let userRow = db.prepare(`SELECT id, school_id, role FROM users WHERE email = ?`).get(cleanParentEmail) as
      | { id: number; school_id: number | null; role: string }
      | undefined;

    if (userRow && (userRow.school_id !== school.id || userRow.role !== 'parent')) {
      throw new Error('CONFLICT_EMAIL');
    }

    let userId: number;
    if (!userRow) {
      const initialPass =
        parentPassword && String(parentPassword).length >= 8
          ? String(parentPassword)
          : crypto.randomBytes(12).toString('hex');
      const uRes = db
        .prepare(
          `INSERT INTO users (school_id, full_name, email, phone, password_hash, role, language)
           VALUES (?, ?, ?, ?, ?, 'parent', 'en')`
        )
        .run(
          school.id,
          String(parentFullName).trim(),
          cleanParentEmail,
          String(parentPhone).trim(),
          hashPassword(initialPass)
        );
      userId = Number(uRes.lastInsertRowid);
    } else {
      userId = userRow.id;
    }

    let parentRow = db
      .prepare(`SELECT id FROM parents WHERE school_id = ? AND user_id = ?`)
      .get(school.id, userId) as { id: number } | undefined;
    if (!parentRow) {
      const pRes = db
        .prepare(
          `INSERT INTO parents (school_id, user_id, full_name, email, phone)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(school.id, userId, String(parentFullName).trim(), cleanParentEmail, String(parentPhone).trim());
      parentRow = { id: Number(pRes.lastInsertRowid) };
    }

    let validClassId: number | null = null;
    if (requestedClassId) {
      const cls = db
        .prepare(`SELECT id FROM classes WHERE id = ? AND school_id = ?`)
        .get(Number(requestedClassId), school.id) as { id: number } | undefined;
      if (cls) validClassId = cls.id;
    }

    const admRes = db
      .prepare(
        `INSERT INTO admissions (
          school_id, parent_id, application_number, status, student_full_name,
          date_of_birth, gender, nationality, previous_school, requested_class_id,
          parent_full_name, telephone, email, history_json
        ) VALUES (?, ?, ?, 'SUBMITTED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        school.id,
        parentRow.id,
        appNumber,
        String(studentFullName).trim(),
        String(dateOfBirth || '').trim(),
        String(gender || '').trim(),
        String(nationality || '').trim(),
        String(previousSchool || '').trim(),
        validClassId,
        String(parentFullName).trim(),
        String(parentPhone).trim(),
        cleanParentEmail,
        JSON.stringify([{ at: new Date().toISOString(), status: 'SUBMITTED', source: 'DEVELOPER_API', apiKeyId: ctx.keyId }])
      );

    return { admissionId: Number(admRes.lastInsertRowid), parentId: parentRow.id };
  });

  try {
    const out = result();
    res.status(201).json({
      ok: true,
      admissionId: out.admissionId,
      applicationNumber: appNumber,
      schoolSlug: school.slug,
      status: 'SUBMITTED',
    });
  } catch (err) {
    if ((err as Error).message === 'CONFLICT_EMAIL') {
      res.status(409).json({ error: 'Parent email belongs to an incompatible account.' });
      return;
    }
    throw err;
  }
});
