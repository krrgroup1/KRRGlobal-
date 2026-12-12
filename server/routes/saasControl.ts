import crypto from 'crypto';
import { Router } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { db, logAudit, SAAS_PROOFS_DIR } from '../db.ts';
import {
  authenticate,
  escapeHtml,
  getAllowedSuperAdminEmails,
  hashPassword,
  isAllowedSuperAdminEmail,
  rateLimit,
  requireRoles,
  requireSchoolContext,
  resolveSafePrivatePath,
  validateUploadedFile,
} from '../security.ts';
import { sendEmailNotification } from '../services/notificationService.ts';
import {
  activateSchoolFromApplication,
  computeEndDates,
  generateSaasAppNumber,
  generateSaasSubmissionRef,
  getEffectiveSchoolSubscription,
  getPlatformSettings,
  parseJsonSafe,
  SaasLimitError,
  SaasPlanRow,
  syncModuleSettingsFromPlan,
} from '../services/saasService.ts';

export const saasControlRouter = Router();

const uploadProof = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function sanitizePublicSettings(raw: ReturnType<typeof getPlatformSettings>) {
  return {
    platform_name: raw.platform_name,
    platform_tagline_en: raw.platform_tagline_en,
    platform_tagline_fr: raw.platform_tagline_fr,
    company_legal_name: raw.company_legal_name,
    support_email: raw.support_email,
    support_phone: raw.support_phone,
    company_address: raw.company_address,
    registration_enabled: Boolean(raw.registration_enabled),
    default_currency: raw.default_currency,
    default_duration_days: raw.default_duration_days,
    default_grace_days: raw.default_grace_days,
    trial_policy_note: raw.trial_policy_note,
    upgrade_policy_note: raw.upgrade_policy_note,
    mtn_momo_enabled: Boolean(raw.mtn_momo_enabled),
    mtn_momo_number: raw.mtn_momo_enabled ? raw.mtn_momo_number : '',
    mtn_momo_account_name: raw.mtn_momo_enabled ? raw.mtn_momo_account_name : '',
    mtn_momo_instructions: raw.mtn_momo_enabled ? raw.mtn_momo_instructions : '',
    orange_money_enabled: Boolean(raw.orange_money_enabled),
    orange_money_number: raw.orange_money_enabled ? raw.orange_money_number : '',
    orange_money_account_name: raw.orange_money_enabled ? raw.orange_money_account_name : '',
    orange_money_instructions: raw.orange_money_enabled ? raw.orange_money_instructions : '',
    accepted_currencies: parseJsonSafe<string[]>(raw.accepted_currencies_json, ['XAF']),
    require_proof_upload: Boolean(raw.require_proof_upload),
    require_transaction_ref: Boolean(raw.require_transaction_ref),
    required_fields: parseJsonSafe<string[]>(raw.required_fields_json, []),
    required_docs: parseJsonSafe<string[]>(raw.required_docs_json, []),
    hero_headline_en: raw.hero_headline_en,
    hero_headline_fr: raw.hero_headline_fr,
    hero_subheadline_en: raw.hero_subheadline_en,
    hero_subheadline_fr: raw.hero_subheadline_fr,
    overview_title_en: raw.overview_title_en,
    overview_title_fr: raw.overview_title_fr,
    overview_body_en: raw.overview_body_en,
    overview_body_fr: raw.overview_body_fr,
    features: parseJsonSafe<Array<Record<string, string>>>(raw.features_json, []),
    benefits: parseJsonSafe<Array<{ role_en: string; role_fr: string; points_en: string[]; points_fr: string[] }>>(
      raw.benefits_json,
      []
    ),
    onboarding_steps: parseJsonSafe<Array<{ step: string; title_en: string; title_fr: string; desc_en: string; desc_fr: string }>>(
      raw.onboarding_steps_json,
      []
    ),
    payment_explanation_en: raw.payment_explanation_en,
    payment_explanation_fr: raw.payment_explanation_fr,
    faqs: parseJsonSafe<Array<{ q_en: string; q_fr: string; a_en: string; a_fr: string }>>(raw.faqs_json, []),
    visible_sections: parseJsonSafe<Record<string, boolean>>(raw.visible_sections_json, {
      overview: true,
      features: true,
      benefits: true,
      pricing: true,
      onboarding: true,
      payment_guide: true,
      faq: true,
      contact: true,
      verify: true,
      schools_directory: false,
    }),
    about_content_en: raw.about_content_en,
    about_content_fr: raw.about_content_fr,
    privacy_policy_en: raw.privacy_policy_en,
    privacy_policy_fr: raw.privacy_policy_fr,
    terms_content_en: raw.terms_content_en,
    terms_content_fr: raw.terms_content_fr,
    payment_policy_en: raw.payment_policy_en,
    payment_policy_fr: raw.payment_policy_fr,
    cookie_notice_en: raw.cookie_notice_en,
    cookie_notice_fr: raw.cookie_notice_fr,
    cookie_consent_enabled: Boolean(raw.cookie_consent_enabled),
    seo_title: raw.seo_title,
    seo_meta_description: raw.seo_meta_description,
    seo_keywords: raw.seo_keywords,
    canonical_base_url: raw.canonical_base_url,
    og_title: raw.og_title,
    og_description: raw.og_description,
    og_image_url: raw.og_image_url,
    robots_directive: raw.robots_directive,
    sitemap_enabled: Boolean(raw.sitemap_enabled),
    adsense_publisher_id: raw.adsense_enabled ? raw.adsense_publisher_id : '',
    adsense_enabled: Boolean(raw.adsense_enabled),
    footer_copyright: raw.footer_copyright,
  };
}

function renderTemplate(tpl: string, vars: Record<string, string>): string {
  let out = tpl || '';
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{${k}}`).join(v);
  }
  return out;
}

// ===========================================================================
// 1. PUBLIC COMMERCIAL SAAS PORTAL & 7-STEP ONBOARDING ENDPOINTS
// ===========================================================================

saasControlRouter.get('/public/saas-portal', (_req, res) => {
  const settings = getPlatformSettings();
  const plans = db
    .prepare(`SELECT * FROM saas_subscription_plans WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`)
    .all() as SaasPlanRow[];

  res.json({
    settings: sanitizePublicSettings(settings),
    plans: plans.map((p) => ({
      ...p,
      allowed_modules: parseJsonSafe<Record<string, boolean>>(p.allowed_modules_json, {}),
      features: parseJsonSafe<string[]>(p.features_json, []),
    })),
  });
});

// Step 2 & 3: Submit school onboarding application -> PENDING_PAYMENT (never activates immediately!)
saasControlRouter.post('/public/school-applications', rateLimit(15, 60_000), async (req, res) => {
  const settings = getPlatformSettings();
  if (!settings.registration_enabled) {
    res.status(403).json({
      error: 'New school registrations are currently paused by platform administration. Contact support for assistance.',
    });
    return;
  }

  const {
    planId,
    schoolName,
    schoolType,
    registrationNumber,
    country,
    city,
    address,
    schoolPhone,
    schoolEmail,
    currency,
    adminFullName,
    adminEmail,
    adminPhone,
    password,
    language,
    extraFields,
    saveDraft,
  } = req.body ?? {};

  const plan = db
    .prepare(`SELECT * FROM saas_subscription_plans WHERE id = ? AND is_active = 1`)
    .get(Number(planId)) as SaasPlanRow | undefined;
  if (!plan) {
    res.status(400).json({ error: 'Please select an active subscription plan.' });
    return;
  }

  if (!schoolName || !adminFullName || !adminEmail || !password || String(password).length < 8) {
    res.status(400).json({
      error: 'School name, administrator full name, email, and password (min 8 chars) are required.',
    });
    return;
  }

  const cleanEmail = String(adminEmail).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    res.status(400).json({ error: 'Please provide a valid administrator email address.' });
    return;
  }

  // Enforce configurable required fields from Super Admin settings
  const reqFields = parseJsonSafe<string[]>(settings.required_fields_json, []);
  const fieldValues: Record<string, unknown> = {
    schoolName,
    schoolType,
    country,
    city,
    schoolPhone,
    adminFullName,
    adminEmail: cleanEmail,
    adminPhone,
    password,
  };
  for (const rf of reqFields) {
    if (!fieldValues[rf] || String(fieldValues[rf]).trim() === '') {
      res.status(400).json({ error: `Required field missing: ${rf}` });
      return;
    }
  }

  if (db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail)) {
    res.status(409).json({ error: 'An account with this administrator email already exists. Please sign in instead.' });
    return;
  }

  const existingPending = db
    .prepare(
      `SELECT id, application_number, status FROM saas_school_applications
       WHERE admin_email = ? AND status NOT IN ('PAYMENT_REJECTED', 'EXPIRED', 'SUSPENDED')
       ORDER BY id DESC LIMIT 1`
    )
    .get(cleanEmail) as { id: number; application_number: string; status: string } | undefined;

  if (existingPending) {
    res.status(409).json({
      error: `An application (${existingPending.application_number}, status: ${existingPending.status}) already exists for ${cleanEmail}. Use the Application Tracker to upload payment proof or check status.`,
      applicationNumber: existingPending.application_number,
    });
    return;
  }

  const appNumber = generateSaasAppNumber();
  const initialStatus = saveDraft ? 'DRAFT' : 'PENDING_PAYMENT';
  const cleanCurrency = String(currency || plan.currency || settings.default_currency || 'XAF')
    .toUpperCase()
    .slice(0, 6);

  const insert = db
    .prepare(
      `INSERT INTO saas_school_applications (
        application_number, plan_id, billing_period, school_name, school_type, registration_number,
        country, city, address, school_phone, school_email, currency, admin_full_name, admin_email,
        admin_phone, admin_password_hash, language, extra_fields_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      appNumber,
      plan.id,
      plan.billing_period,
      String(schoolName).trim(),
      String(schoolType || 'BILINGUAL_SECONDARY').trim(),
      String(registrationNumber || '').trim(),
      String(country || 'CM').trim(),
      String(city || '').trim(),
      String(address || '').trim(),
      String(schoolPhone || adminPhone || '').trim(),
      String(schoolEmail || cleanEmail).trim(),
      cleanCurrency,
      String(adminFullName).trim(),
      cleanEmail,
      String(adminPhone || '').trim(),
      hashPassword(String(password)),
      language === 'fr' ? 'fr' : 'en',
      JSON.stringify(extraFields ?? {}),
      initialStatus
    );

  const appId = Number(insert.lastInsertRowid);
  logAudit({
    schoolId: null,
    actorUserId: null,
    entityType: 'saas_application',
    entityId: appId,
    action: 'SAAS_APPLICATION_CREATED',
    details: { applicationNumber: appNumber, planCode: plan.code, status: initialStatus },
    ipAddress: req.ip,
  });

  if (!saveDraft) {
    const bodyText = renderTemplate(settings.email_app_submitted_tpl, {
      applicationNumber: appNumber,
      schoolName: String(schoolName).trim(),
      planName: plan.name_en,
    });
    await sendEmailNotification({
      schoolId: null,
      to: cleanEmail,
      subject: `[${settings.platform_name}] School Application Received – ${appNumber}`,
      category: 'SAAS_APPLICATION_SUBMITTED',
      html: `<p>Dear ${escapeHtml(String(adminFullName).trim())},</p><p>${escapeHtml(bodyText)}</p><p>Plan: <strong>${escapeHtml(plan.name_en)}</strong> (${escapeHtml(plan.price)} ${escapeHtml(plan.currency)})</p>`,
    });
  }

  res.status(201).json({
    id: appId,
    applicationNumber: appNumber,
    status: initialStatus,
    plan: {
      id: plan.id,
      code: plan.code,
      name_en: plan.name_en,
      name_fr: plan.name_fr,
      billing_period: plan.billing_period,
      duration_days: plan.duration_days,
      price: plan.price,
      currency: plan.currency,
    },
    paymentChannels: {
      mtnMomo: settings.mtn_momo_enabled
        ? {
            enabled: true,
            accountName: settings.mtn_momo_account_name,
            phoneNumber: settings.mtn_momo_number,
            instructions: settings.mtn_momo_instructions,
          }
        : { enabled: false },
      orangeMoney: settings.orange_money_enabled
        ? {
            enabled: true,
            accountName: settings.orange_money_account_name,
            phoneNumber: settings.orange_money_number,
            instructions: settings.orange_money_instructions,
          }
        : { enabled: false },
    },
  });
});

// Optional supporting school accreditation/authorization document upload
saasControlRouter.post(
  '/public/school-applications/:appNumber/documents',
  rateLimit(15, 60_000),
  uploadProof.single('file'),
  (req, res) => {
    const cleanEmail = String(req.body?.adminEmail || '').trim().toLowerCase();
    const app = db
      .prepare(`SELECT id, admin_email, status FROM saas_school_applications WHERE application_number = ?`)
      .get(req.params.appNumber) as { id: number; admin_email: string; status: string } | undefined;

    if (!app) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    if (!cleanEmail || app.admin_email !== cleanEmail) {
      res.status(403).json({ error: 'Administrator email verification failed for this application.' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Document file is required.' });
      return;
    }

    const check = validateUploadedFile(req.file.buffer, req.file.originalname, req.file.mimetype);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    const storedName = `saas_doc_${crypto.randomUUID()}${check.ext}`;
    const dest = resolveSafePrivatePath(SAAS_PROOFS_DIR, storedName);
    fs.writeFileSync(dest, req.file.buffer);
    const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');

    const docType = String(req.body?.docType || 'AUTHORIZATION_LETTER').toUpperCase().slice(0, 40);
    const ins = db
      .prepare(
        `INSERT INTO saas_application_documents (application_id, doc_type, original_filename, stored_filename, mime_type, size_bytes, sha256)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(app.id, docType, path.basename(req.file.originalname).slice(0, 180), storedName, check.detectedMime, req.file.buffer.length, sha256);

    res.status(201).json({ documentId: Number(ins.lastInsertRowid), docType });
  }
);

// Step 4: Upload Mobile Money payment proof screenshot & transaction ref -> PAYMENT_UNDER_REVIEW
saasControlRouter.post(
  '/public/school-applications/:appNumber/payment-proof',
  rateLimit(20, 60_000),
  uploadProof.single('proof'),
  async (req, res) => {
    const settings = getPlatformSettings();
    const { adminEmail, paymentMethod, amountSubmitted, transactionRef, paymentDate, senderNumber, notes } = req.body ?? {};
    const cleanEmail = String(adminEmail || '').trim().toLowerCase();

    const app = db
      .prepare(`SELECT * FROM saas_school_applications WHERE application_number = ?`)
      .get(req.params.appNumber) as Record<string, unknown> | undefined;

    if (!app) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    if (!cleanEmail || String(app.admin_email).toLowerCase() !== cleanEmail) {
      res.status(403).json({ error: 'Administrator email verification failed for this application.' });
      return;
    }
    if (['ACTIVE', 'APPROVED'].includes(String(app.status))) {
      res.status(409).json({ error: 'This school application is already approved and active.' });
      return;
    }

    if (!['MTN_MOMO', 'ORANGE_MONEY'].includes(String(paymentMethod))) {
      res.status(400).json({ error: 'Select a valid payment method (MTN_MOMO or ORANGE_MONEY).' });
      return;
    }
    if (paymentMethod === 'MTN_MOMO' && !settings.mtn_momo_enabled) {
      res.status(400).json({ error: 'MTN Mobile Money is currently disabled for SaaS subscriptions.' });
      return;
    }
    if (paymentMethod === 'ORANGE_MONEY' && !settings.orange_money_enabled) {
      res.status(400).json({ error: 'Orange Money is currently disabled for SaaS subscriptions.' });
      return;
    }

    const amount = Number(amountSubmitted);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Valid positive payment amount is required.' });
      return;
    }

    const cleanTxRef = String(transactionRef || '').trim();
    if (settings.require_transaction_ref && !cleanTxRef) {
      res.status(400).json({ error: 'Transaction reference ID is required.' });
      return;
    }

    if (cleanTxRef) {
      const dupTx = db
        .prepare(
          `SELECT id, submission_ref FROM saas_payment_submissions
           WHERE LOWER(transaction_ref) = LOWER(?) AND status != 'REJECTED'`
        )
        .get(cleanTxRef) as { id: number; submission_ref: string } | undefined;
      if (dupTx) {
        res.status(409).json({ error: `Transaction reference "${cleanTxRef}" has already been submitted.` });
        return;
      }
    }

    if (settings.require_proof_upload && !req.file) {
      res.status(400).json({ error: 'Please attach a payment confirmation screenshot or PDF proof.' });
      return;
    }

    let storedFilename = '';
    let origFilename = '';
    let mimeType = '';
    let sizeBytes = 0;
    let sha256 = '';

    if (req.file) {
      const check = validateUploadedFile(req.file.buffer, req.file.originalname, req.file.mimetype);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      storedFilename = `saas_proof_${crypto.randomUUID()}${check.ext}`;
      const dest = resolveSafePrivatePath(SAAS_PROOFS_DIR, storedFilename);
      fs.writeFileSync(dest, req.file.buffer);
      origFilename = path.basename(req.file.originalname).slice(0, 180);
      mimeType = check.detectedMime;
      sizeBytes = req.file.buffer.length;
      sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    }

    const submissionRef = generateSaasSubmissionRef();
    const plan = db
      .prepare(`SELECT id, name_en, currency FROM saas_subscription_plans WHERE id = ?`)
      .get(app.plan_id) as { id: number; name_en: string; currency: string };

    db.transaction(() => {
      db.prepare(
        `INSERT INTO saas_payment_submissions (
          submission_ref, application_id, plan_id, purpose, payment_method, amount_submitted, currency,
          transaction_ref, payment_date, sender_number, notes,
          proof_stored_filename, proof_original_filename, proof_mime_type, proof_size_bytes, proof_sha256, status
        ) VALUES (?, ?, ?, 'NEW_SCHOOL', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_REVIEW')`
      ).run(
        submissionRef,
        app.id,
        plan.id,
        paymentMethod,
        amount,
        String(app.currency || plan.currency || 'XAF'),
        cleanTxRef,
        String(paymentDate || new Date().toISOString().slice(0, 10)).trim(),
        String(senderNumber || '').trim(),
        String(notes || '').trim(),
        storedFilename,
        origFilename,
        mimeType,
        sizeBytes,
        sha256
      );

      db.prepare(
        `UPDATE saas_school_applications SET status = 'PAYMENT_UNDER_REVIEW', updated_at = datetime('now') WHERE id = ?`
      ).run(app.id);

      logAudit({
        schoolId: null,
        actorUserId: null,
        entityType: 'saas_payment',
        entityId: submissionRef,
        action: 'SAAS_PAYMENT_PROOF_SUBMITTED',
        details: {
          applicationNumber: app.application_number,
          paymentMethod,
          amount,
          transactionRef: cleanTxRef,
        },
        ipAddress: req.ip,
      });
    })();

    // Notify Super Admin billing email
    const alertEmail = settings.payment_alert_email || settings.support_email;
    if (alertEmail) {
      await sendEmailNotification({
        schoolId: null,
        to: alertEmail,
        subject: `[${settings.platform_name}] New Subscription Payment Proof – ${String(app.application_number)}`,
        category: 'SAAS_ADMIN_PAYMENT_ALERT',
        html: `<p>School <strong>${escapeHtml(String(app.school_name))}</strong> (${escapeHtml(String(app.application_number))}) submitted a <strong>${escapeHtml(paymentMethod)}</strong> proof of <strong>${escapeHtml(amount)} ${escapeHtml(String(app.currency))}</strong> (Tx Ref: ${escapeHtml(cleanTxRef)}).</p><p>Review and verify manually in the Super Admin SaaS Control Center before activation.</p>`,
      });
    }

    res.status(201).json({
      submissionRef,
      applicationNumber: app.application_number,
      status: 'PAYMENT_UNDER_REVIEW',
    });
  }
);

// Public Application Status Tracker (requires BOTH applicationNumber AND adminEmail)
saasControlRouter.post('/public/school-applications/track', rateLimit(25, 60_000), (req, res) => {
  const appNumber = String(req.body?.applicationNumber || '').trim().toUpperCase();
  const cleanEmail = String(req.body?.adminEmail || '').trim().toLowerCase();

  if (!appNumber || !cleanEmail) {
    res.status(400).json({ error: 'Both application number and administrator email are required.' });
    return;
  }

  const app = db
    .prepare(
      `SELECT a.id, a.application_number, a.plan_id, a.billing_period, a.school_name, a.school_type,
              a.city, a.country, a.currency, a.admin_full_name, a.admin_email, a.status,
              a.assigned_school_id, a.info_request_message, a.rejection_reason, a.reviewed_at, a.activated_at, a.created_at,
              p.code AS plan_code, p.name_en AS plan_name_en, p.name_fr AS plan_name_fr, p.price AS plan_price, p.currency AS plan_currency, p.duration_days
       FROM saas_school_applications a
       JOIN saas_subscription_plans p ON p.id = a.plan_id
       WHERE UPPER(a.application_number) = ? AND LOWER(a.admin_email) = ?`
    )
    .get(appNumber, cleanEmail) as Record<string, unknown> | undefined;

  if (!app) {
    res.status(404).json({ error: 'No matching school application found for that number and administrator email.' });
    return;
  }

  const submissions = db
    .prepare(
      `SELECT id, submission_ref, payment_method, amount_submitted, currency, transaction_ref, payment_date,
              sender_number, proof_original_filename, status, confirmed_amount, reviewer_notes, created_at, verified_at
       FROM saas_payment_submissions
       WHERE application_id = ?
       ORDER BY created_at DESC`
    )
    .all(app.id);

  const settings = getPlatformSettings();
  res.json({
    application: app,
    submissions,
    paymentChannels: sanitizePublicSettings(settings),
  });
});

// ===========================================================================
// 2. AUTHENTICATED TENANT SUBSCRIPTION STATUS & SELF-RENEWAL / UPGRADE PROOF
// ===========================================================================

saasControlRouter.get('/school/subscription', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const effective = getEffectiveSchoolSubscription(sid);
  const history = db
    .prepare(
      `SELECT h.*, p.name_en AS plan_name_en, p.code AS plan_code
       FROM saas_subscription_history h
       LEFT JOIN saas_subscription_plans p ON p.id = h.plan_id
       WHERE h.school_id = ?
       ORDER BY h.created_at DESC`
    )
    .all(sid);
  const payments = db
    .prepare(
      `SELECT s.*, p.name_en AS plan_name_en
       FROM saas_payment_submissions s
       JOIN saas_subscription_plans p ON p.id = s.plan_id
       WHERE s.school_id = ?
       ORDER BY s.created_at DESC`
    )
    .all(sid);
  const availablePlans = db
    .prepare(`SELECT * FROM saas_subscription_plans WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`)
    .all() as SaasPlanRow[];
  const settings = sanitizePublicSettings(getPlatformSettings());

  res.json({
    ...effective,
    history,
    payments,
    availablePlans,
    paymentChannels: {
      mtnMomo: settings.mtn_momo_enabled
        ? {
            enabled: true,
            accountName: settings.mtn_momo_account_name,
            phoneNumber: settings.mtn_momo_number,
            instructions: settings.mtn_momo_instructions,
          }
        : { enabled: false },
      orangeMoney: settings.orange_money_enabled
        ? {
            enabled: true,
            accountName: settings.orange_money_account_name,
            phoneNumber: settings.orange_money_number,
            instructions: settings.orange_money_instructions,
          }
        : { enabled: false },
    },
  });
});

saasControlRouter.post(
  '/school/subscription/renewal-proof',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar'),
  uploadProof.single('proof'),
  async (req, res) => {
    const sid = req.effectiveSchoolId!;
    const settings = getPlatformSettings();
    const { planId, purpose, paymentMethod, amountSubmitted, transactionRef, paymentDate, senderNumber, notes } = req.body ?? {};

    const targetPlan = db
      .prepare(`SELECT * FROM saas_subscription_plans WHERE id = ? AND is_active = 1`)
      .get(Number(planId)) as SaasPlanRow | undefined;
    if (!targetPlan) {
      res.status(400).json({ error: 'Selected active subscription plan not found.' });
      return;
    }

    const cleanPurpose = ['RENEWAL', 'UPGRADE', 'DOWNGRADE'].includes(String(purpose || '').toUpperCase())
      ? (String(purpose).toUpperCase() as 'RENEWAL' | 'UPGRADE' | 'DOWNGRADE')
      : 'RENEWAL';

    if (cleanPurpose === 'UPGRADE' && !targetPlan.allow_upgrade) {
      res.status(403).json({ error: 'Upgrading to this plan is disabled by platform policy.' });
      return;
    }
    if (cleanPurpose === 'DOWNGRADE' && !targetPlan.allow_downgrade) {
      res.status(403).json({ error: 'Downgrading to this plan is disabled by platform policy.' });
      return;
    }

    if (!['MTN_MOMO', 'ORANGE_MONEY'].includes(String(paymentMethod))) {
      res.status(400).json({ error: 'Valid paymentMethod (MTN_MOMO or ORANGE_MONEY) is required.' });
      return;
    }

    const amount = Number(amountSubmitted);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Valid positive amountSubmitted is required.' });
      return;
    }
    const cleanTxRef = String(transactionRef || '').trim();
    if (!cleanTxRef) {
      res.status(400).json({ error: 'Transaction reference is required.' });
      return;
    }

    const dup = db
      .prepare(`SELECT id FROM saas_payment_submissions WHERE LOWER(transaction_ref) = LOWER(?) AND status != 'REJECTED'`)
      .get(cleanTxRef);
    if (dup) {
      res.status(409).json({ error: 'This transaction reference has already been submitted.' });
      return;
    }

    if (settings.require_proof_upload && !req.file) {
      res.status(400).json({ error: 'Payment confirmation screenshot or PDF is required.' });
      return;
    }

    let storedFilename = '';
    let origFilename = '';
    let mimeType = '';
    let sizeBytes = 0;
    let sha256 = '';
    if (req.file) {
      const check = validateUploadedFile(req.file.buffer, req.file.originalname, req.file.mimetype);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      storedFilename = `saas_renew_${crypto.randomUUID()}${check.ext}`;
      fs.writeFileSync(resolveSafePrivatePath(SAAS_PROOFS_DIR, storedFilename), req.file.buffer);
      origFilename = path.basename(req.file.originalname).slice(0, 180);
      mimeType = check.detectedMime;
      sizeBytes = req.file.buffer.length;
      sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    }

    const submissionRef = generateSaasSubmissionRef();
    db.prepare(
      `INSERT INTO saas_payment_submissions (
        submission_ref, school_id, plan_id, purpose, payment_method, amount_submitted, currency,
        transaction_ref, payment_date, sender_number, notes,
        proof_stored_filename, proof_original_filename, proof_mime_type, proof_size_bytes, proof_sha256, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_REVIEW')`
    ).run(
      submissionRef,
      sid,
      targetPlan.id,
      cleanPurpose,
      paymentMethod,
      amount,
      targetPlan.currency,
      cleanTxRef,
      String(paymentDate || new Date().toISOString().slice(0, 10)).trim(),
      String(senderNumber || '').trim(),
      String(notes || '').trim(),
      storedFilename,
      origFilename,
      mimeType,
      sizeBytes,
      sha256
    );

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'saas_renewal',
      entityId: submissionRef,
      action: `SAAS_${cleanPurpose}_PROOF_SUBMITTED`,
      details: { planCode: targetPlan.code, amount, paymentMethod, transactionRef: cleanTxRef },
      ipAddress: req.ip,
    });

    res.status(201).json({ submissionRef, status: 'PENDING_REVIEW' });
  }
);

// ===========================================================================
// 3. PLATFORM SUPER ADMIN CONTROL CENTER ENDPOINTS
// ===========================================================================

saasControlRouter.get('/saas/overview', authenticate, requireRoles('platform_super_admin'), (_req, res) => {
  const schoolsTotal = (db.prepare(`SELECT COUNT(*) AS cnt FROM schools`).get() as { cnt: number }).cnt;
  const activeSchools = (db.prepare(`SELECT COUNT(*) AS cnt FROM schools WHERE is_active = 1 AND subscription_status IN ('ACTIVE', 'TRIAL', 'GRACE_PERIOD')`).get() as { cnt: number }).cnt;
  const expiredSchools = (db.prepare(`SELECT COUNT(*) AS cnt FROM schools WHERE subscription_status = 'EXPIRED'`).get() as { cnt: number }).cnt;
  const suspendedSchools = (db.prepare(`SELECT COUNT(*) AS cnt FROM schools WHERE subscription_status = 'SUSPENDED' OR is_active = 0`).get() as { cnt: number }).cnt;
  const pendingApps = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM saas_school_applications WHERE status IN ('PENDING_PAYMENT', 'PAYMENT_UNDER_REVIEW', 'ADDITIONAL_INFO_REQUIRED')`).get() as { cnt: number }
  ).cnt;
  const pendingProofs = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM saas_payment_submissions WHERE status = 'PENDING_REVIEW'`).get() as { cnt: number }
  ).cnt;
  const totalSaasRevenue = (
    db.prepare(`SELECT COALESCE(SUM(COALESCE(confirmed_amount, amount_submitted)), 0) AS total FROM saas_payment_submissions WHERE status = 'APPROVED'`).get() as { total: number }
  ).total;

  res.json({
    schoolsTotal,
    activeSchools,
    expiredSchools,
    suspendedSchools,
    pendingApps,
    pendingProofs,
    totalSaasRevenue,
  });
});

saasControlRouter.get('/saas/settings', authenticate, requireRoles('platform_super_admin'), (_req, res) => {
  const raw = getPlatformSettings();
  res.json({
    settings: {
      ...raw,
      accepted_currencies: parseJsonSafe<string[]>(raw.accepted_currencies_json, ['XAF']),
      required_fields: parseJsonSafe<string[]>(raw.required_fields_json, []),
      required_docs: parseJsonSafe<string[]>(raw.required_docs_json, []),
      features: parseJsonSafe(raw.features_json, []),
      benefits: parseJsonSafe(raw.benefits_json, []),
      onboarding_steps: parseJsonSafe(raw.onboarding_steps_json, []),
      faqs: parseJsonSafe(raw.faqs_json, []),
      visible_sections: parseJsonSafe(raw.visible_sections_json, {}),
    },
  });
});

saasControlRouter.put('/saas/settings', authenticate, requireRoles('platform_super_admin'), (req, res) => {
  const b = req.body ?? {};
  const cleanPubId = b.adsense_publisher_id !== undefined ? String(b.adsense_publisher_id).trim() : undefined;
  if (cleanPubId && !/^ca-pub-\d{10,20}$/.test(cleanPubId)) {
    res.status(400).json({ error: 'AdSense Publisher ID must follow the format ca-pub-XXXXXXXXXXXXXXXX.' });
    return;
  }

  const current = getPlatformSettings();
  const str = (key: keyof typeof current, fallback?: string) =>
    b[key] !== undefined ? String(b[key]) : fallback !== undefined ? fallback : String(current[key] ?? '');
  const boolInt = (key: keyof typeof current) =>
    b[key] !== undefined ? (b[key] ? 1 : 0) : Number(current[key] ?? 0);
  const num = (key: keyof typeof current, min = 0) =>
    b[key] !== undefined ? Math.max(min, Number(b[key]) || 0) : Number(current[key] ?? 0);
  const jsonStr = (bodyKey: string, colKey: keyof typeof current) => {
    if (b[bodyKey] !== undefined) {
      return typeof b[bodyKey] === 'string' ? b[bodyKey] : JSON.stringify(b[bodyKey]);
    }
    if (b[colKey] !== undefined) {
      return typeof b[colKey] === 'string' ? String(b[colKey]) : JSON.stringify(b[colKey]);
    }
    return String(current[colKey] ?? '[]');
  };

  db.prepare(
    `UPDATE saas_platform_settings SET
      platform_name = ?, platform_tagline_en = ?, platform_tagline_fr = ?, company_legal_name = ?,
      support_email = ?, support_phone = ?, company_address = ?, registration_enabled = ?,
      default_currency = ?, default_duration_days = ?,
      auto_expire_enabled = ?, default_grace_days = ?, trial_policy_note = ?, upgrade_policy_note = ?,
      mtn_momo_enabled = ?, mtn_momo_number = ?, mtn_momo_account_name = ?, mtn_momo_instructions = ?,
      orange_money_enabled = ?, orange_money_number = ?, orange_money_account_name = ?, orange_money_instructions = ?,
      accepted_currencies_json = ?, require_proof_upload = ?, require_transaction_ref = ?, payment_alert_email = ?,
      required_fields_json = ?, required_docs_json = ?, require_admin_approval = ?,
      email_app_submitted_tpl = ?, email_more_info_tpl = ?, email_rejected_tpl = ?, email_activated_tpl = ?,
      hero_headline_en = ?, hero_headline_fr = ?, hero_subheadline_en = ?, hero_subheadline_fr = ?,
      overview_title_en = ?, overview_title_fr = ?, overview_body_en = ?, overview_body_fr = ?,
      features_json = ?, benefits_json = ?, onboarding_steps_json = ?,
      payment_explanation_en = ?, payment_explanation_fr = ?, faqs_json = ?, visible_sections_json = ?,
      about_content_en = ?, about_content_fr = ?, privacy_policy_en = ?, privacy_policy_fr = ?,
      terms_content_en = ?, terms_content_fr = ?, payment_policy_en = ?, payment_policy_fr = ?,
      cookie_notice_en = ?, cookie_notice_fr = ?, cookie_consent_enabled = ?,
      seo_title = ?, seo_meta_description = ?, seo_keywords = ?, canonical_base_url = ?,
      og_title = ?, og_description = ?, og_image_url = ?, robots_directive = ?, sitemap_enabled = ?,
      adsense_publisher_id = ?, adsense_enabled = ?, footer_copyright = ?, updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    str('platform_name'),
    str('platform_tagline_en'),
    str('platform_tagline_fr'),
    str('company_legal_name'),
    str('support_email'),
    str('support_phone'),
    str('company_address'),
    boolInt('registration_enabled'),
    str('default_currency').toUpperCase().slice(0, 6),
    num('default_duration_days', 1),
    boolInt('auto_expire_enabled'),
    num('default_grace_days', 0),
    str('trial_policy_note'),
    str('upgrade_policy_note'),
    boolInt('mtn_momo_enabled'),
    str('mtn_momo_number'),
    str('mtn_momo_account_name'),
    str('mtn_momo_instructions'),
    boolInt('orange_money_enabled'),
    str('orange_money_number'),
    str('orange_money_account_name'),
    str('orange_money_instructions'),
    jsonStr('accepted_currencies', 'accepted_currencies_json'),
    boolInt('require_proof_upload'),
    boolInt('require_transaction_ref'),
    str('payment_alert_email'),
    jsonStr('required_fields', 'required_fields_json'),
    jsonStr('required_docs', 'required_docs_json'),
    boolInt('require_admin_approval'),
    str('email_app_submitted_tpl'),
    str('email_more_info_tpl'),
    str('email_rejected_tpl'),
    str('email_activated_tpl'),
    str('hero_headline_en'),
    str('hero_headline_fr'),
    str('hero_subheadline_en'),
    str('hero_subheadline_fr'),
    str('overview_title_en'),
    str('overview_title_fr'),
    str('overview_body_en'),
    str('overview_body_fr'),
    jsonStr('features', 'features_json'),
    jsonStr('benefits', 'benefits_json'),
    jsonStr('onboarding_steps', 'onboarding_steps_json'),
    str('payment_explanation_en'),
    str('payment_explanation_fr'),
    jsonStr('faqs', 'faqs_json'),
    jsonStr('visible_sections', 'visible_sections_json'),
    str('about_content_en'),
    str('about_content_fr'),
    str('privacy_policy_en'),
    str('privacy_policy_fr'),
    str('terms_content_en'),
    str('terms_content_fr'),
    str('payment_policy_en'),
    str('payment_policy_fr'),
    str('cookie_notice_en'),
    str('cookie_notice_fr'),
    boolInt('cookie_consent_enabled'),
    str('seo_title'),
    str('seo_meta_description'),
    str('seo_keywords'),
    str('canonical_base_url'),
    str('og_title'),
    str('og_description'),
    str('og_image_url'),
    str('robots_directive'),
    boolInt('sitemap_enabled'),
    cleanPubId !== undefined ? cleanPubId : current.adsense_publisher_id,
    boolInt('adsense_enabled'),
    str('footer_copyright')
  );

  logAudit({
    schoolId: null,
    actorUserId: req.user!.id,
    entityType: 'saas_platform_settings',
    entityId: 1,
    action: 'SAAS_PLATFORM_SETTINGS_UPDATED',
    details: { updatedKeys: Object.keys(b) },
    ipAddress: req.ip,
  });

  res.json({ settings: getPlatformSettings() });
});

// Subscription Plan CRUD
saasControlRouter.get('/saas/plans', authenticate, requireRoles('platform_super_admin'), (_req, res) => {
  const plans = db
    .prepare(
      `SELECT p.*,
              (SELECT COUNT(*) FROM school_subscriptions ss WHERE ss.plan_id = p.id) AS assigned_count,
              (SELECT COUNT(*) FROM saas_school_applications sa WHERE sa.plan_id = p.id) AS application_count
       FROM saas_subscription_plans p
       ORDER BY p.sort_order ASC, p.id ASC`
    )
    .all();
  res.json({ plans });
});

saasControlRouter.post('/saas/plans', authenticate, requireRoles('platform_super_admin'), (req, res) => {
  const b = req.body ?? {};
  const code = String(b.code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
  const nameEn = String(b.name_en || b.nameEn || '').trim();
  if (!code || !nameEn) {
    res.status(400).json({ error: 'Plan code and English name are required.' });
    return;
  }

  const period = ['MONTHLY', 'TERMLY', 'ANNUAL', 'CUSTOM'].includes(String(b.billing_period || 'ANNUAL').toUpperCase())
    ? String(b.billing_period || 'ANNUAL').toUpperCase()
    : 'ANNUAL';
  const durationDays = Math.max(1, Number(b.duration_days ?? (period === 'MONTHLY' ? 30 : period === 'TERMLY' ? 120 : 365)));

  try {
    const ins = db
      .prepare(
        `INSERT INTO saas_subscription_plans (
          code, name_en, name_fr, description_en, description_fr, billing_period, duration_days,
          price, currency, max_students, max_staff, storage_limit_mb, allowed_modules_json, features_json,
          trial_enabled, trial_days, grace_period_days, expired_mode, allow_upgrade, allow_downgrade,
          is_featured, is_active, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        nameEn,
        String(b.name_fr || b.nameFr || nameEn).trim(),
        String(b.description_en || b.descriptionEn || '').trim(),
        String(b.description_fr || b.descriptionFr || '').trim(),
        period,
        durationDays,
        Math.max(0, Number(b.price ?? 0)),
        String(b.currency || 'XAF').toUpperCase().slice(0, 6),
        Math.max(1, Number(b.max_students ?? 500)),
        Math.max(1, Number(b.max_staff ?? 50)),
        Math.max(64, Number(b.storage_limit_mb ?? 2048)),
        typeof b.allowed_modules === 'object' ? JSON.stringify(b.allowed_modules) : String(b.allowed_modules_json || '{}'),
        Array.isArray(b.features) ? JSON.stringify(b.features) : String(b.features_json || '[]'),
        b.trial_enabled ? 1 : 0,
        Math.max(0, Number(b.trial_days ?? 0)),
        Math.max(0, Number(b.grace_period_days ?? 7)),
        b.expired_mode === 'SUSPENDED' ? 'SUSPENDED' : 'READ_ONLY',
        b.allow_upgrade === false || b.allow_upgrade === 0 ? 0 : 1,
        b.allow_downgrade === false || b.allow_downgrade === 0 ? 0 : 1,
        b.is_featured ? 1 : 0,
        b.is_active === false || b.is_active === 0 ? 0 : 1,
        Number(b.sort_order ?? 10)
      );
    const created = db.prepare(`SELECT * FROM saas_subscription_plans WHERE id = ?`).get(ins.lastInsertRowid);
    logAudit({
      schoolId: null,
      actorUserId: req.user!.id,
      entityType: 'saas_plan',
      entityId: Number(ins.lastInsertRowid),
      action: 'SAAS_PLAN_CREATED',
      details: { code, price: b.price },
      ipAddress: req.ip,
    });
    res.status(201).json({ plan: created });
  } catch {
    res.status(409).json({ error: `A subscription plan with code "${code}" already exists.` });
  }
});

saasControlRouter.patch('/saas/plans/:id', authenticate, requireRoles('platform_super_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM saas_subscription_plans WHERE id = ?`).get(id) as SaasPlanRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Subscription plan not found.' });
    return;
  }

  const b = req.body ?? {};
  const period =
    b.billing_period && ['MONTHLY', 'TERMLY', 'ANNUAL', 'CUSTOM'].includes(String(b.billing_period).toUpperCase())
      ? String(b.billing_period).toUpperCase()
      : existing.billing_period;

  db.prepare(
    `UPDATE saas_subscription_plans SET
      name_en = ?, name_fr = ?, description_en = ?, description_fr = ?,
      billing_period = ?, duration_days = ?, price = ?, currency = ?,
      max_students = ?, max_staff = ?, storage_limit_mb = ?,
      allowed_modules_json = ?, features_json = ?,
      trial_enabled = ?, trial_days = ?, grace_period_days = ?, expired_mode = ?,
      allow_upgrade = ?, allow_downgrade = ?, is_featured = ?, is_active = ?, sort_order = ?,
      updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    b.name_en !== undefined ? String(b.name_en).trim() : existing.name_en,
    b.name_fr !== undefined ? String(b.name_fr).trim() : existing.name_fr,
    b.description_en !== undefined ? String(b.description_en).trim() : existing.description_en,
    b.description_fr !== undefined ? String(b.description_fr).trim() : existing.description_fr,
    period,
    b.duration_days !== undefined ? Math.max(1, Number(b.duration_days)) : existing.duration_days,
    b.price !== undefined ? Math.max(0, Number(b.price)) : existing.price,
    b.currency !== undefined ? String(b.currency).toUpperCase().slice(0, 6) : existing.currency,
    b.max_students !== undefined ? Math.max(1, Number(b.max_students)) : existing.max_students,
    b.max_staff !== undefined ? Math.max(1, Number(b.max_staff)) : existing.max_staff,
    b.storage_limit_mb !== undefined ? Math.max(64, Number(b.storage_limit_mb)) : existing.storage_limit_mb,
    b.allowed_modules !== undefined
      ? JSON.stringify(b.allowed_modules)
      : b.allowed_modules_json !== undefined
        ? String(b.allowed_modules_json)
        : existing.allowed_modules_json,
    b.features !== undefined
      ? JSON.stringify(b.features)
      : b.features_json !== undefined
        ? String(b.features_json)
        : existing.features_json,
    b.trial_enabled !== undefined ? (b.trial_enabled ? 1 : 0) : existing.trial_enabled,
    b.trial_days !== undefined ? Math.max(0, Number(b.trial_days)) : existing.trial_days,
    b.grace_period_days !== undefined ? Math.max(0, Number(b.grace_period_days)) : existing.grace_period_days,
    b.expired_mode !== undefined ? (b.expired_mode === 'SUSPENDED' ? 'SUSPENDED' : 'READ_ONLY') : existing.expired_mode,
    b.allow_upgrade !== undefined ? (b.allow_upgrade ? 1 : 0) : existing.allow_upgrade,
    b.allow_downgrade !== undefined ? (b.allow_downgrade ? 1 : 0) : existing.allow_downgrade,
    b.is_featured !== undefined ? (b.is_featured ? 1 : 0) : existing.is_featured,
    b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
    b.sort_order !== undefined ? Number(b.sort_order) : existing.sort_order,
    id
  );

  logAudit({
    schoolId: null,
    actorUserId: req.user!.id,
    entityType: 'saas_plan',
    entityId: id,
    action: 'SAAS_PLAN_UPDATED',
    details: { code: existing.code },
    ipAddress: req.ip,
  });

  res.json({ plan: db.prepare(`SELECT * FROM saas_subscription_plans WHERE id = ?`).get(id) });
});

saasControlRouter.delete('/saas/plans/:id', authenticate, requireRoles('platform_super_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM saas_subscription_plans WHERE id = ?`).get(id) as SaasPlanRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Subscription plan not found.' });
    return;
  }

  const subCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM school_subscriptions WHERE plan_id = ?`).get(id) as { cnt: number }).cnt;
  const appCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM saas_school_applications WHERE plan_id = ?`).get(id) as { cnt: number }).cnt;

  if (subCount > 0 || appCount > 0) {
    db.prepare(`UPDATE saas_subscription_plans SET is_active = 0, updated_at = datetime('now') WHERE id = ?`).run(id);
    res.json({
      ok: true,
      archived: true,
      message: 'Plan is linked to existing schools or applications and was safely archived (deactivated) instead of deleted.',
    });
    return;
  }

  db.prepare(`DELETE FROM saas_subscription_plans WHERE id = ?`).run(id);
  res.json({ ok: true, deleted: true });
});

// Applications & Payment Verification Queue
saasControlRouter.get('/saas/applications', authenticate, requireRoles('platform_super_admin'), (req, res) => {
  const status = String(req.query.status || '').trim();
  const sql = status
    ? `SELECT a.*, p.code AS plan_code, p.name_en AS plan_name_en, p.price AS plan_price, p.currency AS plan_currency, p.duration_days,
              s.slug AS assigned_school_slug
       FROM saas_school_applications a
       JOIN saas_subscription_plans p ON p.id = a.plan_id
       LEFT JOIN schools s ON s.id = a.assigned_school_id
       WHERE a.status = ?
       ORDER BY a.updated_at DESC`
    : `SELECT a.*, p.code AS plan_code, p.name_en AS plan_name_en, p.price AS plan_price, p.currency AS plan_currency, p.duration_days,
              s.slug AS assigned_school_slug
       FROM saas_school_applications a
       JOIN saas_subscription_plans p ON p.id = a.plan_id
       LEFT JOIN schools s ON s.id = a.assigned_school_id
       ORDER BY a.updated_at DESC`;

  const apps = (status ? db.prepare(sql).all(status) : db.prepare(sql).all()) as Array<Record<string, unknown>>;
  const enriched = apps.map((a) => {
    const submissions = db
      .prepare(`SELECT * FROM saas_payment_submissions WHERE application_id = ? ORDER BY created_at DESC`)
      .all(a.id);
    const documents = db
      .prepare(`SELECT id, doc_type, original_filename, mime_type, size_bytes, created_at FROM saas_application_documents WHERE application_id = ?`)
      .all(a.id);
    return { ...a, admin_password_hash: undefined, paymentSubmissions: submissions, documents };
  });

  const renewalPayments = db
    .prepare(
      `SELECT sp.*, sc.name AS school_name, sc.slug AS school_slug, p.code AS plan_code, p.name_en AS plan_name_en, p.price AS plan_price
       FROM saas_payment_submissions sp
       JOIN schools sc ON sc.id = sp.school_id
       JOIN saas_subscription_plans p ON p.id = sp.plan_id
       WHERE sp.application_id IS NULL AND sp.school_id IS NOT NULL
       ORDER BY sp.created_at DESC`
    )
    .all();

  res.json({ applications: enriched, renewalPayments });
});

saasControlRouter.get(
  '/saas/payments/:submissionId/proof',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const sub = db
      .prepare(`SELECT * FROM saas_payment_submissions WHERE id = ?`)
      .get(Number(req.params.submissionId)) as
      | { proof_stored_filename: string; proof_original_filename: string; proof_mime_type: string }
      | undefined;

    if (!sub || !sub.proof_stored_filename) {
      res.status(404).json({ error: 'Payment proof file not found.' });
      return;
    }

    try {
      const filePath = resolveSafePrivatePath(SAAS_PROOFS_DIR, sub.proof_stored_filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Proof file missing from storage.' });
        return;
      }
      res.setHeader('Content-Type', sub.proof_mime_type || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename="${sub.proof_original_filename.replace(/"/g, '')}"`);
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ error: 'Invalid proof path.' });
    }
  }
);

saasControlRouter.get(
  '/saas/applications/:appId/documents/:docId/download',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const doc = db
      .prepare(`SELECT * FROM saas_application_documents WHERE id = ? AND application_id = ?`)
      .get(Number(req.params.docId), Number(req.params.appId)) as
      | { stored_filename: string; original_filename: string; mime_type: string }
      | undefined;

    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    try {
      const filePath = resolveSafePrivatePath(SAAS_PROOFS_DIR, doc.stored_filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'File missing from storage.' });
        return;
      }
      res.setHeader('Content-Type', doc.mime_type);
      res.setHeader('Content-Disposition', `inline; filename="${doc.original_filename.replace(/"/g, '')}"`);
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ error: 'Invalid file path.' });
    }
  }
);

// Step 5 & 6: Manual Super Admin verification & atomic activation
saasControlRouter.post(
  '/saas/applications/:id/verify',
  authenticate,
  requireRoles('platform_super_admin'),
  async (req, res) => {
    const appId = Number(req.params.id);
    const { action, paymentSubmissionId, confirmedAmount, reasonOrNote } = req.body ?? {};
    if (!['CONFIRM_ACTIVATE', 'REJECT', 'REQUEST_INFO'].includes(String(action))) {
      res.status(400).json({ error: 'Action must be CONFIRM_ACTIVATE, REJECT, or REQUEST_INFO.' });
      return;
    }

    const app = db
      .prepare(`SELECT * FROM saas_school_applications WHERE id = ?`)
      .get(appId) as Record<string, unknown> | undefined;
    if (!app) {
      res.status(404).json({ error: 'School application not found.' });
      return;
    }

    const settings = getPlatformSettings();
    const note = String(reasonOrNote || '').trim();

    if (action === 'CONFIRM_ACTIVATE') {
      // Find latest pending or specified submission
      const sub = paymentSubmissionId
        ? (db
            .prepare(`SELECT * FROM saas_payment_submissions WHERE id = ? AND application_id = ?`)
            .get(Number(paymentSubmissionId), appId) as { id: number; amount_submitted: number } | undefined)
        : (db
            .prepare(
              `SELECT * FROM saas_payment_submissions WHERE application_id = ? ORDER BY created_at DESC LIMIT 1`
            )
            .get(appId) as { id: number; amount_submitted: number } | undefined);

      if (!sub && settings.require_proof_upload) {
        res.status(400).json({ error: 'Cannot activate school without a submitted payment proof record.' });
        return;
      }

      try {
        const result = activateSchoolFromApplication({
          applicationId: appId,
          paymentSubmissionId: sub?.id ?? null,
          confirmedAmount: confirmedAmount !== undefined ? Number(confirmedAmount) : sub?.amount_submitted,
          reviewerId: req.user!.id,
          adminNotes: note,
          ipAddress: req.ip || '',
        });

        const baseUrl = settings.canonical_base_url || process.env.APP_URL || '';
        const msgBody = renderTemplate(settings.email_activated_tpl, {
          schoolName: String(app.school_name),
          applicationNumber: String(app.application_number),
          loginUrl: baseUrl || 'the KRR GLOBAL Sign In portal',
        });
        await sendEmailNotification({
          schoolId: result.schoolId,
          to: String(app.admin_email),
          subject: `[${settings.platform_name}] School Activated – ${String(app.school_name)}`,
          category: 'SAAS_SCHOOL_ACTIVATED',
          html: `<p>Dear ${escapeHtml(String(app.admin_full_name))},</p><p>${escapeHtml(msgBody)}</p>`,
        });

        res.json({ ok: true, status: 'ACTIVE', ...result });
      } catch (err) {
        if (err instanceof SaasLimitError) {
          res.status(err.status).json({ error: err.message, code: err.code });
          return;
        }
        throw err;
      }
      return;
    }

    if (!note) {
      res.status(400).json({ error: 'Please provide a clear reason or instructions note for the applicant.' });
      return;
    }

    const nextAppStatus = action === 'REJECT' ? 'PAYMENT_REJECTED' : 'ADDITIONAL_INFO_REQUIRED';
    const nextSubStatus = action === 'REJECT' ? 'REJECTED' : 'ADDITIONAL_INFO_REQUIRED';

    db.transaction(() => {
      db.prepare(
        `UPDATE saas_school_applications SET
          status = ?,
          rejection_reason = CASE WHEN ? = 'PAYMENT_REJECTED' THEN ? ELSE rejection_reason END,
          info_request_message = CASE WHEN ? = 'ADDITIONAL_INFO_REQUIRED' THEN ? ELSE info_request_message END,
          admin_notes = ?,
          reviewed_by = ?,
          reviewed_at = datetime('now'),
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(nextAppStatus, nextAppStatus, note, nextAppStatus, note, note, req.user!.id, appId);

      const targetSubId = paymentSubmissionId
        ? Number(paymentSubmissionId)
        : (
            db
              .prepare(`SELECT id FROM saas_payment_submissions WHERE application_id = ? ORDER BY created_at DESC LIMIT 1`)
              .get(appId) as { id: number } | undefined
          )?.id;

      if (targetSubId) {
        db.prepare(
          `UPDATE saas_payment_submissions SET
            status = ?, reviewer_notes = ?, verified_by = ?, verified_at = datetime('now')
           WHERE id = ?`
        ).run(nextSubStatus, note, req.user!.id, targetSubId);
      }

      logAudit({
        schoolId: null,
        actorUserId: req.user!.id,
        entityType: 'saas_application',
        entityId: appId,
        action: `SAAS_APPLICATION_${nextAppStatus}`,
        details: { note },
        ipAddress: req.ip,
      });
    })();

    const tpl = action === 'REJECT' ? settings.email_rejected_tpl : settings.email_more_info_tpl;
    const msg = renderTemplate(tpl, {
      applicationNumber: String(app.application_number),
      schoolName: String(app.school_name),
      note,
    });
    await sendEmailNotification({
      schoolId: null,
      to: String(app.admin_email),
      subject: `[${settings.platform_name}] Application Update – ${String(app.application_number)}`,
      category: `SAAS_${nextAppStatus}`,
      html: `<p>Dear ${escapeHtml(String(app.admin_full_name))},</p><p>${escapeHtml(msg)}</p>`,
    });

    res.json({ ok: true, status: nextAppStatus });
  }
);

// Super Admin subscription actions on existing schools (renew, extend, suspend, activate, change plan, verify renewal proof)
saasControlRouter.post(
  '/saas/schools/:id/subscription-action',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const schoolId = Number(req.params.id);
    const school = db.prepare(`SELECT * FROM schools WHERE id = ?`).get(schoolId) as Record<string, unknown> | undefined;
    if (!school) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }

    const { action, planId, extendDays, paymentSubmissionId, confirmedAmount, notes } = req.body ?? {};
    const validActions = ['ACTIVATE', 'SUSPEND', 'RENEW', 'EXTEND', 'CHANGE_PLAN', 'EXPIRE', 'REJECT_RENEWAL'];
    if (!validActions.includes(String(action))) {
      res.status(400).json({ error: 'Invalid subscription action.' });
      return;
    }

    const currentSub = db
      .prepare(`SELECT * FROM school_subscriptions WHERE school_id = ? ORDER BY id DESC LIMIT 1`)
      .get(schoolId) as
      | {
          id: number;
          plan_id: number | null;
          plan_name: string;
          ends_at: string | null;
          max_students: number;
          max_staff: number;
          storage_limit_mb: number;
          allowed_modules_json: string;
          expired_mode: string;
        }
      | undefined;

    if (action === 'REJECT_RENEWAL' && paymentSubmissionId) {
      const reason = String(notes || 'Payment proof could not be verified.');
      db.prepare(
        `UPDATE saas_payment_submissions SET status = 'REJECTED', reviewer_notes = ?, verified_by = ?, verified_at = datetime('now')
         WHERE id = ? AND school_id = ?`
      ).run(reason, req.user!.id, Number(paymentSubmissionId), schoolId);
      res.json({ ok: true, status: 'REJECTED' });
      return;
    }

    if (action === 'SUSPEND' || action === 'EXPIRE') {
      const targetStatus = action === 'SUSPEND' ? 'SUSPENDED' : 'EXPIRED';
      db.transaction(() => {
        if (currentSub) {
          db.prepare(`UPDATE school_subscriptions SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(
            targetStatus,
            currentSub.id
          );
        }
        db.prepare(
          `UPDATE schools SET subscription_status = ?, is_active = CASE WHEN ? = 'SUSPENDED' THEN 0 ELSE is_active END WHERE id = ?`
        ).run(targetStatus, targetStatus, schoolId);
        db.prepare(
          `INSERT INTO saas_subscription_history (school_id, plan_id, action, ends_at, notes, actor_user_id)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(schoolId, currentSub?.plan_id ?? null, action === 'SUSPEND' ? 'SUSPENDED' : 'EXPIRED', currentSub?.ends_at ?? null, String(notes || ''), req.user!.id);
        logAudit({
          schoolId,
          actorUserId: req.user!.id,
          entityType: 'school_subscription',
          entityId: schoolId,
          action: `SAAS_SCHOOL_${targetStatus}`,
          details: { notes },
          ipAddress: req.ip,
        });
      })();
      res.json({ ok: true, status: targetStatus });
      return;
    }

    // ACTIVATE / RENEW / EXTEND / CHANGE_PLAN
    const targetPlan = planId
      ? (db.prepare(`SELECT * FROM saas_subscription_plans WHERE id = ?`).get(Number(planId)) as SaasPlanRow | undefined)
      : currentSub?.plan_id
        ? (db.prepare(`SELECT * FROM saas_subscription_plans WHERE id = ?`).get(currentSub.plan_id) as SaasPlanRow | undefined)
        : (db.prepare(`SELECT * FROM saas_subscription_plans WHERE is_active = 1 ORDER BY sort_order ASC LIMIT 1`).get() as SaasPlanRow | undefined);

    if (!targetPlan) {
      res.status(400).json({ error: 'No subscription plan found to apply.' });
      return;
    }

    const daysToAdd = extendDays ? Math.max(1, Number(extendDays)) : targetPlan.duration_days;
    const baseDate =
      action === 'EXTEND' && currentSub?.ends_at && Date.parse(currentSub.ends_at) > Date.now()
        ? new Date(currentSub.ends_at)
        : new Date();
    const { startsAt, endsAt, graceEndsAt } = computeEndDates(daysToAdd, targetPlan.grace_period_days, baseDate);

    const historyAction =
      action === 'CHANGE_PLAN'
        ? 'UPGRADED'
        : action === 'EXTEND'
          ? 'EXTENDED'
          : action === 'ACTIVATE'
            ? 'REACTIVATED'
            : 'RENEWED';

    db.transaction(() => {
      if (currentSub) {
        db.prepare(
          `UPDATE school_subscriptions SET
            plan_id = ?, plan_name = ?, billing_cycle = ?, status = 'ACTIVE',
            starts_at = ?, ends_at = ?, grace_ends_at = ?,
            max_students = ?, max_staff = ?, storage_limit_mb = ?,
            allowed_modules_json = ?, expired_mode = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          targetPlan.id,
          targetPlan.code,
          targetPlan.billing_period,
          startsAt,
          endsAt,
          graceEndsAt,
          targetPlan.max_students,
          targetPlan.max_staff,
          targetPlan.storage_limit_mb,
          targetPlan.allowed_modules_json,
          targetPlan.expired_mode,
          currentSub.id
        );
      } else {
        db.prepare(
          `INSERT INTO school_subscriptions (
            school_id, plan_id, plan_name, billing_cycle, status, starts_at, ends_at, grace_ends_at,
            max_students, max_staff, storage_limit_mb, allowed_modules_json, expired_mode, white_label_enabled, updated_at
          ) VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))`
        ).run(
          schoolId,
          targetPlan.id,
          targetPlan.code,
          targetPlan.billing_period,
          startsAt,
          endsAt,
          graceEndsAt,
          targetPlan.max_students,
          targetPlan.max_staff,
          targetPlan.storage_limit_mb,
          targetPlan.allowed_modules_json,
          targetPlan.expired_mode
        );
      }

      db.prepare(`UPDATE schools SET subscription_plan = ?, subscription_status = 'ACTIVE', is_active = 1 WHERE id = ?`).run(
        targetPlan.code,
        schoolId
      );
      syncModuleSettingsFromPlan(schoolId, targetPlan.allowed_modules_json);

      if (paymentSubmissionId) {
        const pSub = db
          .prepare(`SELECT id, amount_submitted FROM saas_payment_submissions WHERE id = ? AND school_id = ?`)
          .get(Number(paymentSubmissionId), schoolId) as { id: number; amount_submitted: number } | undefined;
        if (pSub) {
          db.prepare(
            `UPDATE saas_payment_submissions SET
              status = 'APPROVED', confirmed_amount = ?, reviewer_notes = ?, verified_by = ?, verified_at = datetime('now')
             WHERE id = ?`
          ).run(
            confirmedAmount !== undefined ? Number(confirmedAmount) : pSub.amount_submitted,
            String(notes || ''),
            req.user!.id,
            pSub.id
          );
        }
      }

      db.prepare(
        `INSERT INTO saas_subscription_history (
          school_id, plan_id, previous_plan_id, action, starts_at, ends_at, notes, actor_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        schoolId,
        targetPlan.id,
        currentSub?.plan_id ?? null,
        historyAction,
        startsAt,
        endsAt,
        String(notes || `${historyAction} (${targetPlan.code})`),
        req.user!.id
      );

      logAudit({
        schoolId,
        actorUserId: req.user!.id,
        entityType: 'school_subscription',
        entityId: schoolId,
        action: `SAAS_SCHOOL_${historyAction}`,
        details: { planCode: targetPlan.code, endsAt, extendDays },
        ipAddress: req.ip,
      });
    })();

    res.json({ ok: true, status: 'ACTIVE', planCode: targetPlan.code, endsAt });
  }
);

saasControlRouter.get(
  '/saas/schools/:id/subscription-history',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const schoolId = Number(req.params.id);
    const effective = getEffectiveSchoolSubscription(schoolId);
    const history = db
      .prepare(
        `SELECT h.*, p.code AS plan_code, p.name_en AS plan_name_en, u.full_name AS actor_name
         FROM saas_subscription_history h
         LEFT JOIN saas_subscription_plans p ON p.id = h.plan_id
         LEFT JOIN users u ON u.id = h.actor_user_id
         WHERE h.school_id = ?
         ORDER BY h.created_at DESC`
      )
      .all(schoolId);
    res.json({ ...effective, history });
  }
);

saasControlRouter.get(
  '/saas/super-admins',
  authenticate,
  requireRoles('platform_super_admin'),
  (_req, res) => {
    const allowedEmails = getAllowedSuperAdminEmails();
    const superAdmins = db
      .prepare(
        `SELECT id, full_name, email, phone, is_active, created_at
         FROM users
         WHERE role = 'platform_super_admin'
         ORDER BY id ASC`
      )
      .all() as Array<{ id: number; full_name: string; email: string; phone: string; is_active: number; created_at: string }>;
    res.json({ allowedEmails, superAdmins });
  }
);

saasControlRouter.post(
  '/saas/super-admins',
  authenticate,
  requireRoles('platform_super_admin'),
  (req, res) => {
    const { fullName, email, phone, password, language } = req.body ?? {};
    if (!fullName || !email || !password || String(password).length < 8) {
      res.status(400).json({ error: 'Full name, email, and password (min 8 chars) are required.' });
      return;
    }

    const cleanEmail = String(email).trim().toLowerCase();
    if (!isAllowedSuperAdminEmail(cleanEmail)) {
      logAudit({
        schoolId: null,
        actorUserId: req.user!.id,
        entityType: 'user',
        entityId: cleanEmail,
        action: 'UNAUTHORIZED_SUPER_ADMIN_GRANT_ATTEMPT',
        details: { targetEmail: cleanEmail },
        ipAddress: req.ip,
      });
      res.status(403).json({
        error: 'Only authorized platform administrator emails may be granted Super Admin access.',
      });
      return;
    }

    const exists = db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(cleanEmail);
    if (exists) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const ins = db
      .prepare(
        `INSERT INTO users (school_id, full_name, email, phone, password_hash, role, language)
         VALUES (NULL, ?, ?, ?, ?, 'platform_super_admin', ?)`
      )
      .run(
        String(fullName).trim(),
        cleanEmail,
        String(phone || '').trim(),
        hashPassword(String(password)),
        language === 'fr' ? 'fr' : 'en'
      );

    const newId = Number(ins.lastInsertRowid);
    logAudit({
      schoolId: null,
      actorUserId: req.user!.id,
      entityType: 'user',
      entityId: newId,
      action: 'AUTHORIZED_SUPER_ADMIN_PROVISIONED',
      details: { email: cleanEmail },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: newId, email: cleanEmail, role: 'platform_super_admin' });
  }
);

