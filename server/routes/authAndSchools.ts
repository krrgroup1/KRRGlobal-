import { Router } from 'express';
import { db, logAudit } from '../db.ts';
import {
  authenticate,
  createSession,
  deleteSessionByToken,
  getAllowedSuperAdminEmails,
  hashPassword,
  isAllowedSuperAdminEmail,
  rateLimit,
  requireRoles,
  requireSchoolContext,
  verifyPassword,
} from '../security.ts';
import { FEE_CATEGORIES } from '../services/feeSnapshotService.ts';
import {
  assertTenantQuota,
  getEffectiveSchoolSubscription,
  SaasLimitError,
  seedStandardSchoolStructure,
  slugify,
} from '../services/saasService.ts';
import { getDefaultPublicPagesForSchool } from './academicAndConfig.ts';

export const authAndSchoolsRouter = Router();

function countClaimedAllowedSuperAdmins(): number {
  const allowed = getAllowedSuperAdminEmails();
  if (allowed.length === 0) return 0;
  const placeholders = allowed.map(() => '?').join(', ');
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM users
       WHERE role = 'platform_super_admin' AND is_active = 1 AND LOWER(email) IN (${placeholders})`
    )
    .get(...allowed) as { cnt: number };
  return row.cnt;
}

authAndSchoolsRouter.get('/auth/bootstrap-status', (_req, res) => {
  const allowedClaimedCount = countClaimedAllowedSuperAdmins();
  const schoolCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM schools WHERE is_active = 1`).get() as { cnt: number }).cnt;
  res.json({
    needsSetup: allowedClaimedCount === 0,
    hasBootstrapPasscodeEnv: Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim()),
    publicSchoolCount: schoolCount,
  });
});

authAndSchoolsRouter.post('/auth/setup', rateLimit(10, 60_000), (req, res) => {
  const { fullName, email, phone, password, bootstrapPasscode, language } = req.body ?? {};

  if (!fullName || !email || !password || String(password).length < 8) {
    res.status(400).json({ error: 'Full name, valid email, and password (min 8 chars) are required.' });
    return;
  }

  const cleanEmail = String(email).trim().toLowerCase();
  if (!isAllowedSuperAdminEmail(cleanEmail)) {
    logAudit({
      schoolId: null,
      actorUserId: null,
      entityType: 'user',
      entityId: cleanEmail,
      action: 'UNAUTHORIZED_SUPER_ADMIN_CLAIM_ATTEMPT',
      details: { email: cleanEmail },
      ipAddress: req.ip,
    });
    res.status(403).json({
      error: 'This email address is not authorized to claim Platform Super Admin access.',
    });
    return;
  }

  const configuredPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
  if (configuredPasscode && bootstrapPasscode !== configuredPasscode) {
    res.status(403).json({ error: 'Invalid bootstrap passcode.' });
    return;
  }

  const existingEmail = db.prepare(`SELECT id FROM users WHERE LOWER(email) = ?`).get(cleanEmail);
  if (existingEmail) {
    res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
    return;
  }

  const alreadyClaimed = countClaimedAllowedSuperAdmins() > 0;
  const passcodeVerified = Boolean(configuredPasscode && bootstrapPasscode === configuredPasscode);
  if (alreadyClaimed && !passcodeVerified) {
    res.status(403).json({ error: 'Platform administrator is already configured. Please sign in.' });
    return;
  }

  const lang = language === 'fr' ? 'fr' : 'en';

  const result = db.transaction(() => {
    const again = countClaimedAllowedSuperAdmins();
    if (again > 0 && !passcodeVerified) {
      throw new Error('ALREADY_CLAIMED');
    }

    const userRes = db
      .prepare(
        `INSERT INTO users (school_id, full_name, email, phone, password_hash, role, language)
         VALUES (NULL, ?, ?, ?, ?, 'platform_super_admin', ?)`
      )
      .run(String(fullName).trim(), cleanEmail, String(phone ?? '').trim(), hashPassword(String(password)), lang);

    const userId = Number(userRes.lastInsertRowid);
    logAudit({
      schoolId: null,
      actorUserId: userId,
      entityType: 'user',
      entityId: userId,
      action: 'PLATFORM_SUPER_ADMIN_CLAIMED',
      details: { email: cleanEmail },
      ipAddress: req.ip,
    });
    return userId;
  })();

  const { token, expiresAt } = createSession(result, req.ip || '', req.get('user-agent') || '');
  const user = db.prepare(`SELECT id, school_id, full_name, email, phone, role, language FROM users WHERE id = ?`).get(result);
  res.status(201).json({ token, expiresAt, user });
});

authAndSchoolsRouter.post('/auth/register-school', rateLimit(10, 60_000), (req, res, next) => {
  if (!req.headers.authorization) {
    res.status(403).json({
      error:
        'Direct public school registration is disabled. Please choose a subscription plan and submit a school onboarding application with Mobile Money payment verification.',
    });
    return;
  }
  authenticate(req, res, () => {
    if (req.user?.role !== 'platform_super_admin') {
      res.status(403).json({
        error:
          'Only a Platform Super Administrator can provision a school directly. Public schools must complete subscription onboarding and payment verification.',
      });
      return;
    }
    next();
  });
}, (req, res) => {
  const {
    schoolName,
    country,
    currency,
    city,
    schoolPhone,
    schoolEmail,
    ownerName,
    ownerEmail,
    ownerPhone,
    password,
    language,
    initializeStructure,
  } = req.body ?? {};

  if (!schoolName || !ownerName || !ownerEmail || !password || String(password).length < 8) {
    res.status(400).json({
      error: 'School name, administrator name, email, and password (min 8 chars) are required.',
    });
    return;
  }

  const cleanEmail = String(ownerEmail).trim().toLowerCase();
  const existingEmail = db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail);
  if (existingEmail) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  let baseSlug = slugify(String(schoolName)) || 'school';
  let slug = baseSlug;
  let counter = 1;
  while (db.prepare(`SELECT id FROM schools WHERE slug = ?`).get(slug)) {
    counter += 1;
    slug = `${baseSlug}-${counter}`;
  }

  const cleanCurrency = String(currency || 'XAF').toUpperCase().slice(0, 6);
  const lang = language === 'fr' ? 'fr' : 'en';

  const { userId, schoolId } = db.transaction(() => {
    const sRes = db
      .prepare(
        `INSERT INTO schools (
          slug, name, country, currency, city, phone, email, seo_title, seo_description, public_description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        slug,
        String(schoolName).trim(),
        String(country || 'CM').trim(),
        cleanCurrency,
        String(city || '').trim(),
        String(schoolPhone || ownerPhone || '').trim(),
        String(schoolEmail || cleanEmail).trim(),
        `${String(schoolName).trim()} – Admissions & Fees | KRR GLOBAL`,
        `Official online admissions, academic verification, and school fee payment portal for ${String(schoolName).trim()}.`,
        `${String(schoolName).trim()} manages online student registration, academic results, installment plans, and verified MTN MoMo / Orange Money fee payments via KRR GLOBAL.`
      );
    const createdSchoolId = Number(sRes.lastInsertRowid);

    db.prepare(
      `INSERT INTO school_subscriptions (school_id, plan_name, billing_cycle, status, max_students, white_label_enabled)
       VALUES (?, 'PRO_MULTI_MOMO', 'ANNUAL', 'ACTIVE', 2000, 1)`
    ).run(createdSchoolId);

    const uRes = db
      .prepare(
        `INSERT INTO users (school_id, full_name, email, phone, password_hash, role, language)
         VALUES (?, ?, ?, ?, ?, 'school_owner', ?)`
      )
      .run(
        createdSchoolId,
        String(ownerName).trim(),
        cleanEmail,
        String(ownerPhone || '').trim(),
        hashPassword(String(password)),
        lang
      );
    const createdUserId = Number(uRes.lastInsertRowid);

    if (initializeStructure !== false) {
      seedStandardSchoolStructure(createdSchoolId, cleanCurrency);
    }

    logAudit({
      schoolId: createdSchoolId,
      actorUserId: createdUserId,
      entityType: 'school',
      entityId: createdSchoolId,
      action: 'SCHOOL_REGISTERED',
      details: { slug, currency: cleanCurrency },
      ipAddress: req.ip,
    });

    return { userId: createdUserId, schoolId: createdSchoolId };
  })();

  const { token, expiresAt } = createSession(userId, req.ip || '', req.get('user-agent') || '');
  const user = db.prepare(`SELECT id, school_id, full_name, email, phone, role, language FROM users WHERE id = ?`).get(userId);
  const school = db.prepare(`SELECT * FROM schools WHERE id = ?`).get(schoolId);
  res.status(201).json({ token, expiresAt, user, school });
});

authAndSchoolsRouter.post('/auth/register-parent', rateLimit(15, 60_000), (req, res) => {
  const { schoolId, fullName, email, phone, whatsappNumber, address, emergencyContact, password, language } = req.body ?? {};
  if (!schoolId || !fullName || !email || !phone || !password || String(password).length < 8) {
    res.status(400).json({ error: 'School, full name, email, telephone, and password (min 8 chars) are required.' });
    return;
  }

  const school = db.prepare(`SELECT * FROM schools WHERE id = ? AND is_active = 1`).get(Number(schoolId));
  if (!school) {
    res.status(404).json({ error: 'Selected school was not found or is inactive.' });
    return;
  }

  const cleanEmail = String(email).trim().toLowerCase();
  const exists = db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail);
  if (exists) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const lang = language === 'fr' ? 'fr' : 'en';
  const userId = db.transaction(() => {
    const uRes = db
      .prepare(
        `INSERT INTO users (school_id, full_name, email, phone, password_hash, role, language)
         VALUES (?, ?, ?, ?, ?, 'parent', ?)`
      )
      .run(
        Number(schoolId),
        String(fullName).trim(),
        cleanEmail,
        String(phone).trim(),
        hashPassword(String(password)),
        lang
      );
    const uid = Number(uRes.lastInsertRowid);

    db.prepare(
      `INSERT INTO parents (school_id, user_id, full_name, email, phone, whatsapp_number, address, emergency_contact)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      Number(schoolId),
      uid,
      String(fullName).trim(),
      cleanEmail,
      String(phone).trim(),
      String(whatsappNumber || phone).trim(),
      String(address || '').trim(),
      String(emergencyContact || '').trim()
    );

    db.prepare(
      `INSERT INTO notification_preferences (school_id, user_id, email_reminders, whatsapp_reminders, payment_alerts, academic_alerts)
       VALUES (?, ?, 1, 1, 1, 1)`
    ).run(Number(schoolId), uid);

    logAudit({
      schoolId: Number(schoolId),
      actorUserId: uid,
      entityType: 'parent',
      entityId: uid,
      action: 'PARENT_REGISTERED',
      ipAddress: req.ip,
    });

    return uid;
  })();

  const { token, expiresAt } = createSession(userId, req.ip || '', req.get('user-agent') || '');
  const user = db.prepare(`SELECT id, school_id, full_name, email, phone, role, language FROM users WHERE id = ?`).get(userId);
  res.status(201).json({ token, expiresAt, user, school });
});

authAndSchoolsRouter.post('/auth/login', rateLimit(20, 60_000), (req, res) => {
  const { email, password } = req.body ?? {};
  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const cleanEmail = String(email).trim().toLowerCase();
  const userRow = db
    .prepare(`SELECT * FROM users WHERE LOWER(email) = ?`)
    .get(cleanEmail) as
    | {
        id: number;
        school_id: number | null;
        full_name: string;
        email: string;
        phone: string;
        password_hash: string;
        role: string;
        language: 'en' | 'fr';
        is_active: number;
      }
    | undefined;

  if (!userRow || !verifyPassword(String(password), userRow.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  if (!userRow.is_active) {
    res.status(403).json({ error: 'This user account has been deactivated.' });
    return;
  }

  if (userRow.role === 'platform_super_admin' && !isAllowedSuperAdminEmail(userRow.email)) {
    logAudit({
      schoolId: null,
      actorUserId: userRow.id,
      entityType: 'user',
      entityId: userRow.id,
      action: 'UNAUTHORIZED_SUPER_ADMIN_LOGIN_BLOCKED',
      details: { email: userRow.email },
      ipAddress: req.ip,
    });
    res.status(403).json({ error: 'This email address is not authorized for Platform Super Admin access.' });
    return;
  }

  const { token, expiresAt } = createSession(userRow.id, req.ip || '', req.get('user-agent') || '');
  const school = userRow.school_id
    ? db.prepare(`SELECT * FROM schools WHERE id = ?`).get(userRow.school_id)
    : null;

  res.json({
    token,
    expiresAt,
    user: {
      id: userRow.id,
      school_id: userRow.school_id,
      full_name: userRow.full_name,
      email: userRow.email,
      phone: userRow.phone,
      role: userRow.role,
      language: userRow.language,
    },
    school,
  });
});

authAndSchoolsRouter.post('/auth/logout', authenticate, (req, res) => {
  const token = req.headers.authorization?.slice(7).trim();
  if (token) deleteSessionByToken(token);
  res.json({ ok: true });
});

authAndSchoolsRouter.get('/auth/me', authenticate, (req, res) => {
  const school = req.effectiveSchoolId
    ? db.prepare(`SELECT * FROM schools WHERE id = ?`).get(req.effectiveSchoolId)
    : null;
  const prefs =
    req.effectiveSchoolId && req.user
      ? db
          .prepare(`SELECT * FROM notification_preferences WHERE school_id = ? AND user_id = ?`)
          .get(req.effectiveSchoolId, req.user.id)
      : null;
  res.json({ user: req.user, school, preferences: prefs });
});

authAndSchoolsRouter.patch('/auth/preferences', authenticate, (req, res) => {
  const { language, emailReminders, whatsappReminders, paymentAlerts, academicAlerts } = req.body ?? {};
  if (language === 'en' || language === 'fr') {
    db.prepare(`UPDATE users SET language = ? WHERE id = ?`).run(language, req.user!.id);
  }
  if (req.effectiveSchoolId) {
    db.prepare(
      `INSERT INTO notification_preferences (school_id, user_id, email_reminders, whatsapp_reminders, payment_alerts, academic_alerts)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(school_id, user_id) DO UPDATE SET
         email_reminders = excluded.email_reminders,
         whatsapp_reminders = excluded.whatsapp_reminders,
         payment_alerts = excluded.payment_alerts,
         academic_alerts = excluded.academic_alerts`
    ).run(
      req.effectiveSchoolId,
      req.user!.id,
      emailReminders === false ? 0 : 1,
      whatsappReminders === false ? 0 : 1,
      paymentAlerts === false ? 0 : 1,
      academicAlerts === false ? 0 : 1
    );

    if (req.user!.role === 'parent') {
      db.prepare(`UPDATE parents SET email_opt_in = ?, whatsapp_opt_in = ? WHERE user_id = ? AND school_id = ?`).run(
        emailReminders === false ? 0 : 1,
        whatsappReminders === false ? 0 : 1,
        req.user!.id,
        req.effectiveSchoolId
      );
    }
  }
  res.json({ ok: true });
});

// Public SEO directory & school profile pages (never expose private student/financial data)
authAndSchoolsRouter.get('/public/schools', (_req, res) => {
  const schools = db
    .prepare(
      `SELECT id, slug, name, short_name, slogan, school_type, country, currency, city, region, phone, email, website,
              seo_title, seo_description, public_description, academic_programmes, facilities, favicon_url
       FROM schools WHERE is_active = 1 ORDER BY name ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const enriched = schools.map((s) => {
    const logo = db
      .prepare(`SELECT id FROM school_branding_assets WHERE school_id = ? AND asset_type = 'MAIN_LOGO' AND is_active = 1 LIMIT 1`)
      .get(s.id) as { id: number } | undefined;
    return { ...s, main_logo_url: logo ? `/api/public/branding-assets/${logo.id}` : '' };
  });

  res.json({ schools: enriched });
});

authAndSchoolsRouter.get('/public/schools/:slug', (req, res) => {
  const school = db
    .prepare(
      `SELECT id, slug, name, short_name, legal_name, school_type, slogan, country, currency, city, region, division,
              address, postal_address, gps_location, phone, secondary_phone, whatsapp_contact, email,
              admissions_email, finance_email, admin_email, website, registration_number, authorization_ref, tax_id,
              social_links_json, opening_hours, default_language, available_languages_json,
              education_systems_json, education_pathways_json, copyright_text, copyright_year_auto,
              footer_description, quick_links_json, main_nav_json, footer_nav_json, emergency_contact_info,
              seo_title, seo_description, seo_keywords, public_description, academic_programmes, facilities, faqs_json,
              favicon_url, white_label_footer
       FROM schools WHERE slug = ? AND is_active = 1`
    )
    .get(req.params.slug) as Record<string, unknown> | undefined;

  if (!school) {
    res.status(404).json({ error: 'School profile not found.' });
    return;
  }

  const announcements = db
    .prepare(
      `SELECT id, title, body, created_at FROM announcements
       WHERE school_id = ? AND is_public = 1 ORDER BY created_at DESC LIMIT 8`
    )
    .all(school.id);

  const events = db
    .prepare(
      `SELECT id, title_en, title_fr, event_type, start_date, end_date, location, description, is_public
       FROM school_events
       WHERE school_id = ? AND is_public = 1
       ORDER BY start_date ASC LIMIT 8`
    )
    .all(school.id);

  const classes = db
    .prepare(
      `SELECT c.id, c.name, c.name_en, c.name_fr, c.section, c.stream, c.level_code, c.education_system,
              c.pathway_type, c.trade_id, c.stream_id, c.exam_category, c.admission_eligible,
              tt.code AS trade_code, tt.name_en AS trade_name_en, tt.name_fr AS trade_name_fr,
              es.code AS stream_code, es.name_en AS stream_name_en, es.name_fr AS stream_name_fr
       FROM classes c
       JOIN academic_years ay ON ay.id = c.academic_year_id
       LEFT JOIN technical_trades tt ON tt.id = c.trade_id
       LEFT JOIN education_streams es ON es.id = c.stream_id
       WHERE c.school_id = ? AND ay.is_current = 1 AND COALESCE(c.is_active, 1) = 1
       ORDER BY c.level_order ASC, c.name ASC`
    )
    .all(school.id);

  const pathways = db
    .prepare(`SELECT id, system_code, pathway_type, code, name_en, name_fr, description_en, description_fr FROM education_pathways WHERE school_id = ? AND is_active = 1 ORDER BY system_code ASC, id ASC`)
    .all(school.id);

  const trades = db
    .prepare(`SELECT id, system_code, code, name_en, name_fr, description_en, description_fr FROM technical_trades WHERE school_id = ? AND is_active = 1 ORDER BY system_code ASC, name_en ASC`)
    .all(school.id);

  const streams = db
    .prepare(`SELECT id, system_code, pathway_type, stream_category, code, name_en, name_fr, description_en, description_fr FROM education_streams WHERE school_id = ? AND is_active = 1 ORDER BY system_code ASC, name_en ASC`)
    .all(school.id);

  const activeAssets = db
    .prepare(`SELECT id, asset_type, mime_type FROM school_branding_assets WHERE school_id = ? AND is_active = 1`)
    .all(school.id) as Array<{ id: number; asset_type: string; mime_type: string }>;

  const branding: Record<string, string> = {};
  for (const a of activeAssets) {
    branding[a.asset_type] = `/api/public/branding-assets/${a.id}`;
  }

  const savedPages = db
    .prepare(`SELECT * FROM school_public_pages WHERE school_id = ? ORDER BY sort_order ASC`)
    .all(school.id) as Array<Record<string, unknown>>;
  const defaultPages = getDefaultPublicPagesForSchool(school);
  const bySlug = new Map(savedPages.map((p) => [String(p.slug), p]));
  const pages = [
    ...defaultPages.map((d) => {
      const ov = bySlug.get(d.slug);
      return ov ? { ...d, ...ov } : { ...d, status: 'PUBLISHED' };
    }),
    ...savedPages.filter((p) => !defaultPages.some((d) => d.slug === p.slug)),
  ].filter((p) => (p as { status?: string }).status === 'PUBLISHED');

  const publishedFeeSchedule = db
    .prepare(
      `SELECT sfs.id, sfs.title, sfs.version, sfs.snapshot_json, sfs.published_at, ay.name AS academic_year_name
       FROM school_fee_schedules sfs
       JOIN academic_years ay ON ay.id = sfs.academic_year_id
       WHERE sfs.school_id = ? AND sfs.status = 'PUBLISHED'
       ORDER BY sfs.published_at DESC LIMIT 1`
    )
    .get(school.id) ?? null;

  const adSettings = db
    .prepare(
      `SELECT adsense_publisher_id, auto_ads_enabled, ads_enabled, ad_units_json, placements_json,
              show_desktop, show_mobile, cookie_consent_enabled
       FROM website_advertising_settings WHERE school_id = ?`
    )
    .get(school.id) ?? {
      adsense_publisher_id: '',
      auto_ads_enabled: 0,
      ads_enabled: 0,
      ad_units_json: '{}',
      placements_json: '{"header":false,"sidebar":true,"in_content":false,"footer":false}',
      show_desktop: 1,
      show_mobile: 1,
      cookie_consent_enabled: 1,
    };

  res.json({
    school,
    announcements,
    events,
    classes,
    pathways,
    trades,
    streams,
    branding,
    pages,
    publishedFeeSchedule,
    advertising: adSettings,
  });
});

// Platform Super Admin multi-school management
authAndSchoolsRouter.get('/schools', authenticate, requireRoles('platform_super_admin'), (_req, res) => {
  const schools = db
    .prepare(
      `SELECT s.*,
              (SELECT COUNT(*) FROM students st WHERE st.school_id = s.id AND st.status = 'ACTIVE') AS student_count,
              (SELECT COUNT(*) FROM users u WHERE u.school_id = s.id AND u.is_active = 1 AND u.role NOT IN ('parent', 'student')) AS staff_count,
              (SELECT COUNT(*) FROM admissions ad WHERE ad.school_id = s.id) AS admission_count,
              (SELECT COALESCE(SUM(pt.amount_confirmed), 0) FROM payment_transactions pt WHERE pt.school_id = s.id AND pt.status = 'CONFIRMED') AS confirmed_revenue,
              (SELECT ss.plan_id FROM school_subscriptions ss WHERE ss.school_id = s.id ORDER BY ss.id DESC LIMIT 1) AS sub_plan_id,
              (SELECT ss.plan_name FROM school_subscriptions ss WHERE ss.school_id = s.id ORDER BY ss.id DESC LIMIT 1) AS sub_plan_name,
              (SELECT ss.ends_at FROM school_subscriptions ss WHERE ss.school_id = s.id ORDER BY ss.id DESC LIMIT 1) AS sub_ends_at,
              (SELECT ss.max_students FROM school_subscriptions ss WHERE ss.school_id = s.id ORDER BY ss.id DESC LIMIT 1) AS sub_max_students,
              (SELECT ss.max_staff FROM school_subscriptions ss WHERE ss.school_id = s.id ORDER BY ss.id DESC LIMIT 1) AS sub_max_staff
       FROM schools s ORDER BY s.created_at DESC`
    )
    .all();
  res.json({ schools });
});

authAndSchoolsRouter.get('/school/settings', authenticate, requireSchoolContext, (req, res) => {
  const school = db.prepare(`SELECT * FROM schools WHERE id = ?`).get(req.effectiveSchoolId);
  const effective = getEffectiveSchoolSubscription(req.effectiveSchoolId!);
  res.json({ school, subscription: effective.subscription, subscriptionSummary: effective });
});

authAndSchoolsRouter.patch(
  '/school/settings',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal'),
  (req, res) => {
    const allowedFields = [
      'name',
      'short_name',
      'legal_name',
      'school_type',
      'education_systems_json',
      'education_pathways_json',
      'slogan',
      'country',
      'currency',
      'timezone',
      'address',
      'postal_address',
      'city',
      'region',
      'division',
      'gps_location',
      'phone',
      'secondary_phone',
      'whatsapp_contact',
      'email',
      'admissions_email',
      'finance_email',
      'admin_email',
      'website',
      'social_links_json',
      'opening_hours',
      'default_language',
      'available_languages_json',
      'registration_number',
      'authorization_ref',
      'tax_id',
      'receipt_declaration',
      'authorized_signatory_name',
      'authorized_signatory_title',
      'white_label_footer',
      'copyright_text',
      'copyright_year_auto',
      'footer_description',
      'quick_links_json',
      'main_nav_json',
      'footer_nav_json',
      'emergency_contact_info',
      'seo_title',
      'seo_description',
      'seo_keywords',
      'public_description',
      'academic_programmes',
      'facilities',
      'faqs_json',
    ] as const;

    const updates: string[] = [];
    const values: unknown[] = [];

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = ?`);
        values.push(req.body[field]);
      }
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'No valid settings fields provided.' });
      return;
    }

    values.push(req.effectiveSchoolId);
    db.prepare(`UPDATE schools SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    logAudit({
      schoolId: req.effectiveSchoolId!,
      actorUserId: req.user!.id,
      entityType: 'school_settings',
      entityId: req.effectiveSchoolId!,
      action: 'SCHOOL_SETTINGS_UPDATED',
      details: { fields: Object.keys(req.body ?? {}) },
      ipAddress: req.ip,
    });

    const school = db.prepare(`SELECT * FROM schools WHERE id = ?`).get(req.effectiveSchoolId);
    res.json({ school });
  }
);

authAndSchoolsRouter.get(
  '/school/staff',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal'),
  (req, res) => {
    const staff = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.language, u.is_active, u.created_at,
                sp.department_id, d.name_en AS department_name, sp.staff_code, sp.job_title,
                sp.employment_type, sp.employment_status, sp.hire_date
         FROM users u
         LEFT JOIN staff_profiles sp ON sp.user_id = u.id
         LEFT JOIN departments d ON d.id = sp.department_id
         WHERE u.school_id = ? AND u.role NOT IN ('parent', 'student')
         ORDER BY u.created_at DESC`
      )
      .all(req.effectiveSchoolId);
    const assignments = db
      .prepare(
        `SELECT ta.*, u.full_name AS teacher_name, c.name AS class_name, s.name AS subject_name, ay.name AS year_name
         FROM teacher_assignments ta
         JOIN users u ON u.id = ta.teacher_user_id
         JOIN classes c ON c.id = ta.class_id
         JOIN subjects s ON s.id = ta.subject_id
         JOIN academic_years ay ON ay.id = ta.academic_year_id
         WHERE ta.school_id = ?`
      )
      .all(req.effectiveSchoolId);
    res.json({ staff, assignments });
  }
);

authAndSchoolsRouter.post(
  '/school/staff',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal'),
  (req, res) => {
    const { fullName, email, phone, role, password, language } = req.body ?? {};
    const staffRoles = ['school_owner', 'principal', 'bursar', 'accountant', 'admissions_officer', 'teacher'];
    if (!fullName || !email || !password || !staffRoles.includes(role) || String(password).length < 8) {
      res.status(400).json({ error: 'Valid staff name, email, role, and password (min 8 chars) required.' });
      return;
    }

    try {
      assertTenantQuota(req.effectiveSchoolId!, { kind: 'staff' });
    } catch (err) {
      if (err instanceof SaasLimitError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      throw err;
    }

    const cleanEmail = String(email).trim().toLowerCase();
    if (db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail)) {
      res.status(409).json({ error: 'Email already registered.' });
      return;
    }

    const insert = db
      .prepare(
        `INSERT INTO users (school_id, full_name, email, phone, password_hash, role, language)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.effectiveSchoolId,
        String(fullName).trim(),
        cleanEmail,
        String(phone || '').trim(),
        hashPassword(String(password)),
        role,
        language === 'fr' ? 'fr' : 'en'
      );

    logAudit({
      schoolId: req.effectiveSchoolId!,
      actorUserId: req.user!.id,
      entityType: 'staff_user',
      entityId: Number(insert.lastInsertRowid),
      action: 'STAFF_CREATED',
      details: { role, email: cleanEmail },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: Number(insert.lastInsertRowid) });
  }
);

authAndSchoolsRouter.post(
  '/school/teacher-assignments',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal'),
  (req, res) => {
    const { teacherUserId, classId, subjectId, academicYearId, tradeId, streamId } = req.body ?? {};
    const teacher = db
      .prepare(`SELECT id FROM users WHERE id = ? AND school_id = ? AND role = 'teacher'`)
      .get(Number(teacherUserId), req.effectiveSchoolId);
    if (!teacher) {
      res.status(404).json({ error: 'Teacher not found in this school.' });
      return;
    }
    const insert = db
      .prepare(
        `INSERT OR IGNORE INTO teacher_assignments (school_id, teacher_user_id, class_id, subject_id, academic_year_id, trade_id, stream_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        req.effectiveSchoolId,
        Number(teacherUserId),
        Number(classId),
        Number(subjectId),
        Number(academicYearId),
        tradeId ? Number(tradeId) : null,
        streamId ? Number(streamId) : null
      );
    res.status(201).json({ id: Number(insert.lastInsertRowid) });
  }
);

authAndSchoolsRouter.delete(
  '/school/teacher-assignments/:id',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal'),
  (req, res) => {
    db.prepare(`DELETE FROM teacher_assignments WHERE id = ? AND school_id = ?`).run(Number(req.params.id), req.effectiveSchoolId);
    res.json({ ok: true });
  }
);

authAndSchoolsRouter.get('/school/academics-config', authenticate, requireSchoolContext, (req, res) => {
  const academicYears = db
    .prepare(`SELECT * FROM academic_years WHERE school_id = ? ORDER BY start_date DESC`)
    .all(req.effectiveSchoolId);
  const classes = db
    .prepare(
      `SELECT c.*, ay.name AS academic_year_name,
              tt.code AS trade_code, tt.name_en AS trade_name_en, tt.name_fr AS trade_name_fr,
              es.code AS stream_code, es.name_en AS stream_name_en, es.name_fr AS stream_name_fr
       FROM classes c
       JOIN academic_years ay ON ay.id = c.academic_year_id
       LEFT JOIN technical_trades tt ON tt.id = c.trade_id
       LEFT JOIN education_streams es ON es.id = c.stream_id
       WHERE c.school_id = ? ORDER BY c.level_order ASC`
    )
    .all(req.effectiveSchoolId);
  const subjects = db
    .prepare(`SELECT * FROM subjects WHERE school_id = ? ORDER BY name ASC`)
    .all(req.effectiveSchoolId);
  const trades = db
    .prepare(`SELECT * FROM technical_trades WHERE school_id = ? ORDER BY system_code ASC, name_en ASC`)
    .all(req.effectiveSchoolId);
  const streams = db
    .prepare(`SELECT * FROM education_streams WHERE school_id = ? ORDER BY system_code ASC, name_en ASC`)
    .all(req.effectiveSchoolId);
  const feeStructures = db
    .prepare(
      `SELECT fs.*, c.name AS class_name, ay.name AS academic_year_name,
              tt.name_en AS trade_name, es.name_en AS stream_name
       FROM fee_structures fs
       LEFT JOIN classes c ON c.id = fs.class_id
       JOIN academic_years ay ON ay.id = fs.academic_year_id
       LEFT JOIN technical_trades tt ON tt.id = fs.trade_id
       LEFT JOIN education_streams es ON es.id = fs.stream_id
       WHERE fs.school_id = ? ORDER BY fs.due_date ASC`
    )
    .all(req.effectiveSchoolId);
  const announcements = db
    .prepare(`SELECT * FROM announcements WHERE school_id = ? ORDER BY created_at DESC LIMIT 20`)
    .all(req.effectiveSchoolId);

  res.json({ academicYears, classes, subjects, trades, streams, feeStructures, announcements });
});

authAndSchoolsRouter.post(
  '/school/academic-years',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal'),
  (req, res) => {
    const { name, startDate, endDate, isCurrent } = req.body ?? {};
    if (!name || !startDate || !endDate) {
      res.status(400).json({ error: 'Name, start date, and end date are required.' });
      return;
    }
    const id = db.transaction(() => {
      if (isCurrent) {
        db.prepare(`UPDATE academic_years SET is_current = 0 WHERE school_id = ?`).run(req.effectiveSchoolId);
      }
      const r = db
        .prepare(`INSERT INTO academic_years (school_id, name, start_date, end_date, is_current) VALUES (?, ?, ?, ?, ?)`)
        .run(req.effectiveSchoolId, String(name).trim(), startDate, endDate, isCurrent ? 1 : 0);
      return Number(r.lastInsertRowid);
    })();
    res.status(201).json({ id });
  }
);

authAndSchoolsRouter.post(
  '/school/classes',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal'),
  (req, res) => {
    const {
      academicYearId,
      name,
      nameEn,
      nameFr,
      levelCode,
      section,
      stream,
      capacity,
      department,
      classTeacherUserId,
      examCategory,
      nextClassId,
      admissionEligible,
      levelOrder,
      minPromotionAverage,
      educationSystem,
      pathwayType,
      pathwayId,
      tradeId,
      streamId,
    } = req.body ?? {};
    if (!academicYearId || (!name && !nameEn)) {
      res.status(400).json({ error: 'Academic year and class name are required.' });
      return;
    }
    const cleanName = String(name || nameEn).trim();
    const r = db
      .prepare(
        `INSERT INTO classes (
          school_id, academic_year_id, name, name_en, name_fr, level_code, section, stream,
          capacity, department, class_teacher_user_id, exam_category, next_class_id,
          admission_eligible, level_order, min_promotion_average, education_system, pathway_type, pathway_id,
          trade_id, stream_id, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        req.effectiveSchoolId,
        Number(academicYearId),
        cleanName,
        String(nameEn || cleanName).trim(),
        String(nameFr || cleanName).trim(),
        String(levelCode || '').trim(),
        String(section || 'General').trim(),
        String(stream || '').trim(),
        Number(capacity ?? 60),
        String(department || '').trim(),
        classTeacherUserId ? Number(classTeacherUserId) : null,
        String(examCategory || '').trim(),
        nextClassId ? Number(nextClassId) : null,
        admissionEligible === false ? 0 : 1,
        Number(levelOrder || 1),
        Number(minPromotionAverage ?? 10.0),
        String(educationSystem || 'ANGLOPHONE').toUpperCase(),
        String(pathwayType || (tradeId ? 'TECHNICAL' : 'GENERAL')).toUpperCase(),
        pathwayId ? Number(pathwayId) : null,
        tradeId ? Number(tradeId) : null,
        streamId ? Number(streamId) : null
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

authAndSchoolsRouter.post(
  '/school/subjects',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal'),
  (req, res) => {
    const { name, nameEn, nameFr, code, coefficient, descriptionEn, descriptionFr, subjectType, department, defaultHasPractical } =
      req.body ?? {};
    const cleanName = String(name || nameEn || '').trim();
    if (!cleanName || !code) {
      res.status(400).json({ error: 'Subject name and code are required.' });
      return;
    }
    try {
      const r = db
        .prepare(
          `INSERT INTO subjects (
            school_id, name, name_en, name_fr, code, coefficient, description_en, description_fr,
            subject_type, department, default_has_practical, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          req.effectiveSchoolId,
          cleanName,
          String(nameEn || cleanName).trim(),
          String(nameFr || cleanName).trim(),
          String(code).trim().toUpperCase(),
          Number(coefficient ?? 1),
          String(descriptionEn || '').trim(),
          String(descriptionFr || '').trim(),
          String(subjectType || 'CORE').toUpperCase(),
          String(department || '').trim(),
          defaultHasPractical ? 1 : 0
        );
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: `Subject code "${String(code).trim().toUpperCase()}" already exists in this school.` });
    }
  }
);

authAndSchoolsRouter.post(
  '/school/fee-structures',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  (req, res) => {
    const {
      academicYearId,
      classId,
      classIds,
      educationSystem,
      pathwayType,
      pathwayId,
      tradeId,
      streamId,
      category,
      title,
      description,
      amount,
      dueDate,
      isMandatory,
      studentCategory,
      effectiveStartDate,
      expiryDate,
      isActive,
    } = req.body ?? {};

    if (!academicYearId || !title || amount === undefined || Number(amount) < 0 || !dueDate) {
      res.status(400).json({ error: 'Academic year, title, non-negative amount, and due date are required.' });
      return;
    }

    const cat = String(category || 'TUITION').toUpperCase();
    if (!FEE_CATEGORIES.includes(cat as (typeof FEE_CATEGORIES)[number])) {
      res.status(400).json({ error: `Unsupported fee category "${cat}".` });
      return;
    }

    const multiIds = Array.isArray(classIds) ? classIds.map(Number).filter((n) => !Number.isNaN(n)) : [];
    const school = db.prepare(`SELECT currency FROM schools WHERE id = ?`).get(req.effectiveSchoolId) as { currency: string };
    const r = db
      .prepare(
        `INSERT INTO fee_structures (
          school_id, academic_year_id, class_id, class_ids_json, education_system, pathway_type, pathway_id,
          trade_id, stream_id, category, title, description, amount, currency, due_date, is_mandatory,
          student_category, effective_start_date, expiry_date, is_active, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.effectiveSchoolId,
        Number(academicYearId),
        classId ? Number(classId) : multiIds.length === 1 ? multiIds[0] : null,
        JSON.stringify(multiIds),
        String(educationSystem || '').toUpperCase(),
        String(pathwayType || '').toUpperCase(),
        pathwayId ? Number(pathwayId) : null,
        tradeId ? Number(tradeId) : null,
        streamId ? Number(streamId) : null,
        cat,
        String(title).trim(),
        String(description || '').trim(),
        Number(amount),
        school.currency,
        dueDate,
        isMandatory === false ? 0 : 1,
        String(studentCategory || 'ALL').toUpperCase(),
        String(effectiveStartDate || '').trim(),
        String(expiryDate || '').trim(),
        isActive === false ? 0 : 1,
        req.user!.id
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

authAndSchoolsRouter.post(
  '/school/announcements',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  (req, res) => {
    const { title, body, isPublic } = req.body ?? {};
    if (!title || !body) {
      res.status(400).json({ error: 'Title and body are required.' });
      return;
    }
    const r = db
      .prepare(`INSERT INTO announcements (school_id, title, body, is_public, created_by) VALUES (?, ?, ?, ?, ?)`)
      .run(req.effectiveSchoolId, String(title).trim(), String(body).trim(), isPublic ? 1 : 0, req.user!.id);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);
