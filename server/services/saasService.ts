import crypto from 'crypto';
import { db, logAudit } from '../db.ts';
import { ensureCompleteCameroonClassesForSchool } from './feeSnapshotService.ts';

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function seedStandardSchoolStructure(schoolId: number, currency: string): void {
  const yearRes = db
    .prepare(
      `INSERT INTO academic_years (school_id, name, start_date, end_date, is_current)
       VALUES (?, '2026-2027', '2026-09-01', '2027-06-30', 1)`
    )
    .run(schoolId);
  const academicYearId = Number(yearRes.lastInsertRowid);

  // Seed complete Anglophone (Technical Year 1–7, General Form 1–Upper Sixth) and Francophone levels
  ensureCompleteCameroonClassesForSchool(schoolId, academicYearId);

  const subjectDefs = [
    ['Mathematics', 'MATH', 4.0],
    ['English Language', 'ENG', 3.0],
    ['French Language', 'FR', 3.0],
    ['Sciences / Physics & Chemistry', 'SCI', 3.0],
    ['History & Civics', 'HIST', 2.0],
    ['Computer Science / ICT', 'ICT', 2.0],
  ] as const;

  const insertSubject = db.prepare(
    `INSERT INTO subjects (school_id, name, code, coefficient) VALUES (?, ?, ?, ?)`
  );
  for (const [name, code, coef] of subjectDefs) {
    insertSubject.run(schoolId, name, code, coef);
  }

  const defaultTuition = currency === 'XAF' ? 150000 : 450;
  const defaultReg = currency === 'XAF' ? 25000 : 60;
  db.prepare(
    `INSERT INTO fee_structures (school_id, academic_year_id, class_id, category, title, amount, currency, due_date, is_mandatory)
     VALUES (?, ?, NULL, 'REGISTRATION', 'Annual Registration & Enrollment Fee', ?, ?, '2026-09-15', 1),
            (?, ?, NULL, 'TUITION', 'Annual Tuition Fee', ?, ?, '2027-03-31', 1)`
  ).run(schoolId, academicYearId, defaultReg, currency, schoolId, academicYearId, defaultTuition, currency);

  db.prepare(
    `INSERT INTO installment_policies (
      school_id, academic_year_id, name, min_initial_payment_pct, num_installments,
      min_installment_amount, max_period_days, grace_days, allow_custom_dates, is_active
    ) VALUES (?, ?, 'Standard 3-Tranche School Fee Plan', 30, 3, ?, 210, 5, 1, 1)`
  ).run(schoolId, academicYearId, currency === 'XAF' ? 15000 : 50);
}

export class SaasLimitError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface SaasPlanRow {
  id: number;
  code: string;
  name_en: string;
  name_fr: string;
  description_en: string;
  description_fr: string;
  billing_period: 'MONTHLY' | 'TERMLY' | 'ANNUAL' | 'CUSTOM';
  duration_days: number;
  price: number;
  currency: string;
  max_students: number;
  max_staff: number;
  storage_limit_mb: number;
  allowed_modules_json: string;
  features_json: string;
  trial_enabled: number;
  trial_days: number;
  grace_period_days: number;
  expired_mode: 'READ_ONLY' | 'SUSPENDED';
  allow_upgrade: number;
  allow_downgrade: number;
  is_featured: number;
  is_active: number;
  sort_order: number;
}

export interface SaasPlatformSettings {
  id: number;
  platform_name: string;
  platform_tagline_en: string;
  platform_tagline_fr: string;
  company_legal_name: string;
  support_email: string;
  support_phone: string;
  company_address: string;
  registration_enabled: number;
  default_currency: string;
  default_duration_days: number;
  auto_expire_enabled: number;
  default_grace_days: number;
  trial_policy_note: string;
  upgrade_policy_note: string;
  mtn_momo_enabled: number;
  mtn_momo_number: string;
  mtn_momo_account_name: string;
  mtn_momo_instructions: string;
  orange_money_enabled: number;
  orange_money_number: string;
  orange_money_account_name: string;
  orange_money_instructions: string;
  accepted_currencies_json: string;
  require_proof_upload: number;
  require_transaction_ref: number;
  payment_alert_email: string;
  required_fields_json: string;
  required_docs_json: string;
  require_admin_approval: number;
  email_app_submitted_tpl: string;
  email_more_info_tpl: string;
  email_rejected_tpl: string;
  email_activated_tpl: string;
  hero_headline_en: string;
  hero_headline_fr: string;
  hero_subheadline_en: string;
  hero_subheadline_fr: string;
  overview_title_en: string;
  overview_title_fr: string;
  overview_body_en: string;
  overview_body_fr: string;
  features_json: string;
  benefits_json: string;
  onboarding_steps_json: string;
  payment_explanation_en: string;
  payment_explanation_fr: string;
  faqs_json: string;
  visible_sections_json: string;
  about_content_en: string;
  about_content_fr: string;
  privacy_policy_en: string;
  privacy_policy_fr: string;
  terms_content_en: string;
  terms_content_fr: string;
  payment_policy_en: string;
  payment_policy_fr: string;
  cookie_notice_en: string;
  cookie_notice_fr: string;
  cookie_consent_enabled: number;
  seo_title: string;
  seo_meta_description: string;
  seo_keywords: string;
  canonical_base_url: string;
  og_title: string;
  og_description: string;
  og_image_url: string;
  robots_directive: string;
  sitemap_enabled: number;
  adsense_publisher_id: string;
  adsense_enabled: number;
  footer_copyright: string;
  updated_at: string;
}

export function getPlatformSettings(): SaasPlatformSettings {
  db.prepare(`INSERT OR IGNORE INTO saas_platform_settings (id) VALUES (1)`).run();
  return db.prepare(`SELECT * FROM saas_platform_settings WHERE id = 1`).get() as SaasPlatformSettings;
}

export function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function computeEndDates(durationDays: number, graceDays: number, fromDate = new Date()) {
  const startIso = fromDate.toISOString();
  const endsDate = new Date(fromDate.getTime() + Math.max(1, durationDays) * 86_400_000);
  const graceDate = new Date(endsDate.getTime() + Math.max(0, graceDays) * 86_400_000);
  return {
    startsAt: startIso,
    endsAt: endsDate.toISOString(),
    graceEndsAt: graceDate.toISOString(),
  };
}

export function syncModuleSettingsFromPlan(schoolId: number, allowedModulesJson: string): void {
  const mods = parseJsonSafe<Record<string, boolean>>(allowedModulesJson, {});
  db.prepare(`INSERT OR IGNORE INTO school_module_settings (school_id) VALUES (?)`).run(schoolId);
  db.prepare(
    `UPDATE school_module_settings SET
      library_enabled = CASE WHEN ? = 0 THEN 0 ELSE library_enabled END,
      resources_enabled = CASE WHEN ? = 0 THEN 0 ELSE resources_enabled END,
      transport_enabled = CASE WHEN ? = 0 THEN 0 ELSE transport_enabled END,
      boarding_enabled = CASE WHEN ? = 0 THEN 0 ELSE boarding_enabled END,
      messaging_enabled = CASE WHEN ? = 0 THEN 0 ELSE messaging_enabled END,
      timetable_enabled = CASE WHEN ? = 0 THEN 0 ELSE timetable_enabled END,
      hr_attendance_enabled = CASE WHEN ? = 0 THEN 0 ELSE hr_attendance_enabled END,
      updated_at = datetime('now')
     WHERE school_id = ?`
  ).run(
    mods.library === false ? 0 : 1,
    mods.resources === false ? 0 : 1,
    mods.transport === false ? 0 : 1,
    mods.boarding === false ? 0 : 1,
    mods.messaging === false ? 0 : 1,
    mods.timetable === false ? 0 : 1,
    mods.hr_attendance === false ? 0 : 1,
    schoolId
  );
}

export function getEffectiveSchoolSubscription(schoolId: number) {
  const settings = getPlatformSettings();
  const school = db.prepare(`SELECT id, name, subscription_plan, subscription_status, is_active FROM schools WHERE id = ?`).get(
    schoolId
  ) as { id: number; name: string; subscription_plan: string; subscription_status: string; is_active: number } | undefined;

  const sub = db
    .prepare(`SELECT * FROM school_subscriptions WHERE school_id = ? ORDER BY id DESC LIMIT 1`)
    .get(schoolId) as
    | {
        id: number;
        school_id: number;
        plan_id: number | null;
        plan_name: string;
        billing_cycle: string;
        status: string;
        starts_at: string;
        ends_at: string | null;
        grace_ends_at: string | null;
        max_students: number;
        max_staff: number;
        storage_limit_mb: number;
        allowed_modules_json: string;
        expired_mode: string;
        white_label_enabled: number;
      }
    | undefined;

  const plan = sub?.plan_id
    ? (db.prepare(`SELECT * FROM saas_subscription_plans WHERE id = ?`).get(sub.plan_id) as SaasPlanRow | undefined)
    : undefined;

  let effectiveStatus = String(sub?.status || school?.subscription_status || 'ACTIVE').toUpperCase();
  const nowMs = Date.now();
  const endsMs = sub?.ends_at ? Date.parse(sub.ends_at) : NaN;
  const graceMs = sub?.grace_ends_at
    ? Date.parse(sub.grace_ends_at)
    : Number.isFinite(endsMs)
      ? endsMs + Math.max(0, settings.default_grace_days) * 86_400_000
      : NaN;

  if (sub && settings.auto_expire_enabled && ['ACTIVE', 'TRIAL', 'GRACE_PERIOD'].includes(effectiveStatus)) {
    if (Number.isFinite(graceMs) && nowMs > graceMs) {
      if (sub.status !== 'EXPIRED') {
        db.prepare(`UPDATE school_subscriptions SET status = 'EXPIRED', updated_at = datetime('now') WHERE id = ?`).run(sub.id);
        db.prepare(`UPDATE schools SET subscription_status = 'EXPIRED' WHERE id = ?`).run(schoolId);
        db.prepare(
          `INSERT INTO saas_subscription_history (school_id, plan_id, action, ends_at, notes)
           VALUES (?, ?, 'EXPIRED', ?, 'Automatic expiry after end of grace period')`
        ).run(schoolId, sub.plan_id, sub.ends_at);
      }
      effectiveStatus = 'EXPIRED';
    } else if (Number.isFinite(endsMs) && nowMs > endsMs) {
      if (sub.status !== 'GRACE_PERIOD') {
        db.prepare(`UPDATE school_subscriptions SET status = 'GRACE_PERIOD', updated_at = datetime('now') WHERE id = ?`).run(sub.id);
        db.prepare(`UPDATE schools SET subscription_status = 'GRACE_PERIOD' WHERE id = ?`).run(schoolId);
      }
      effectiveStatus = 'GRACE_PERIOD';
    }
  }

  if (school && school.is_active === 0) {
    effectiveStatus = 'SUSPENDED';
  }

  const studentCount = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM students WHERE school_id = ? AND status = 'ACTIVE'`).get(schoolId) as {
      cnt: number;
    }
  ).cnt;
  const staffCount = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM users WHERE school_id = ? AND is_active = 1 AND role NOT IN ('parent', 'student')`
      )
      .get(schoolId) as { cnt: number }
  ).cnt;

  const maxStudents = sub?.max_students || plan?.max_students || 1000;
  const maxStaff = sub?.max_staff || plan?.max_staff || 50;
  const storageLimitMb = sub?.storage_limit_mb || plan?.storage_limit_mb || 2048;
  const allowedModules = parseJsonSafe<Record<string, boolean>>(
    sub?.allowed_modules_json && sub.allowed_modules_json !== '{}' ? sub.allowed_modules_json : plan?.allowed_modules_json,
    {
      library: true,
      resources: true,
      transport: true,
      boarding: true,
      messaging: true,
      timetable: true,
      hr_attendance: true,
    }
  );

  const isSuspendedBlocked = effectiveStatus === 'SUSPENDED';
  const isExpiredBlocked = effectiveStatus === 'EXPIRED';

  return {
    subscription: sub ?? null,
    plan: plan ?? null,
    effectiveStatus,
    isSuspendedBlocked,
    isExpiredBlocked,
    limits: {
      maxStudents,
      maxStaff,
      storageLimitMb,
      allowedModules,
    },
    usage: {
      students: studentCount,
      staff: staffCount,
    },
  };
}

export function assertTenantQuota(
  schoolId: number,
  check: {
    kind: 'mutation' | 'student' | 'staff' | 'module';
    additionalCount?: number;
    moduleKey?: string;
  }
): void {
  const status = getEffectiveSchoolSubscription(schoolId);

  if (status.isSuspendedBlocked) {
    throw new SaasLimitError(
      402,
      'SUBSCRIPTION_SUSPENDED',
      'This school subscription is currently suspended. Contact KRR GLOBAL billing or submit renewal payment proof.'
    );
  }
  if (status.isExpiredBlocked) {
    throw new SaasLimitError(
      402,
      'SUBSCRIPTION_EXPIRED',
      'Your school subscription and grace period have expired. Renew your plan with verified Mobile Money proof to resume enrolling or editing records.'
    );
  }

  if (check.kind === 'student') {
    const add = Math.max(1, check.additionalCount ?? 1);
    if (status.usage.students + add > status.limits.maxStudents) {
      throw new SaasLimitError(
        402,
        'STUDENT_QUOTA_EXCEEDED',
        `Student capacity reached (${status.usage.students}/${status.limits.maxStudents} active students on ${status.plan?.name_en || status.subscription?.plan_name || 'current plan'}). Upgrade your subscription plan to enroll more students.`
      );
    }
  }

  if (check.kind === 'staff') {
    const add = Math.max(1, check.additionalCount ?? 1);
    if (status.usage.staff + add > status.limits.maxStaff) {
      throw new SaasLimitError(
        402,
        'STAFF_QUOTA_EXCEEDED',
        `Staff quota reached (${status.usage.staff}/${status.limits.maxStaff} active staff accounts on your plan). Upgrade your subscription plan to add more staff.`
      );
    }
  }

  if (check.kind === 'module' && check.moduleKey) {
    if (status.limits.allowedModules[check.moduleKey] === false) {
      throw new SaasLimitError(
        403,
        'MODULE_NOT_INCLUDED_IN_PLAN',
        `The "${check.moduleKey}" module is not included in your school’s active subscription plan. Upgrade your plan to unlock this feature.`
      );
    }
  }
}

export function activateSchoolFromApplication(params: {
  applicationId: number;
  paymentSubmissionId?: number | null;
  confirmedAmount?: number;
  reviewerId: number;
  adminNotes?: string;
  ipAddress?: string;
}): { schoolId: number; slug: string; subscriptionId: number; ownerUserId: number } {
  const { applicationId, paymentSubmissionId, confirmedAmount, reviewerId, adminNotes = '', ipAddress = '' } = params;

  return db.transaction(() => {
    const app = db
      .prepare(`SELECT * FROM saas_school_applications WHERE id = ?`)
      .get(applicationId) as Record<string, unknown> | undefined;

    if (!app) {
      throw new SaasLimitError(404, 'APP_NOT_FOUND', 'School onboarding application not found.');
    }
    if (app.assigned_school_id || ['ACTIVE', 'APPROVED'].includes(String(app.status))) {
      throw new SaasLimitError(
        409,
        'ALREADY_ACTIVATED',
        'This school application has already been approved and provisioned. Duplicate tenant creation is blocked.'
      );
    }

    const plan = db
      .prepare(`SELECT * FROM saas_subscription_plans WHERE id = ?`)
      .get(app.plan_id) as SaasPlanRow | undefined;
    if (!plan) {
      throw new SaasLimitError(404, 'PLAN_NOT_FOUND', 'Selected subscription plan no longer exists.');
    }

    const cleanEmail = String(app.admin_email).trim().toLowerCase();
    if (db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail)) {
      throw new SaasLimitError(
        409,
        'EMAIL_IN_USE',
        `An active user account with administrator email ${cleanEmail} already exists.`
      );
    }

    let baseSlug = slugify(String(app.school_name)) || 'school';
    let slug = baseSlug;
    let counter = 1;
    while (db.prepare(`SELECT id FROM schools WHERE slug = ?`).get(slug)) {
      counter += 1;
      slug = `${baseSlug}-${counter}`;
    }

    const cleanCurrency = String(app.currency || plan.currency || 'XAF').toUpperCase().slice(0, 6);
    const schoolName = String(app.school_name).trim();
    const sRes = db
      .prepare(
        `INSERT INTO schools (
          slug, name, school_type, registration_number, country, currency, city, address,
          phone, email, seo_title, seo_description, public_description, subscription_plan, subscription_status, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 1)`
      )
      .run(
        slug,
        schoolName,
        String(app.school_type || 'BILINGUAL_SECONDARY'),
        String(app.registration_number || ''),
        String(app.country || 'CM'),
        cleanCurrency,
        String(app.city || ''),
        String(app.address || ''),
        String(app.school_phone || app.admin_phone || ''),
        String(app.school_email || cleanEmail),
        `${schoolName} – Admissions & Fees | KRR GLOBAL`,
        `Official online admissions, academic verification, and school fee payment portal for ${schoolName}.`,
        `${schoolName} manages online student registration, academic results, installment plans, and verified MTN MoMo / Orange Money fee payments via KRR GLOBAL.`,
        plan.code
      );
    const createdSchoolId = Number(sRes.lastInsertRowid);

    const { startsAt, endsAt, graceEndsAt } = computeEndDates(plan.duration_days, plan.grace_period_days);
    const subRes = db
      .prepare(
        `INSERT INTO school_subscriptions (
          school_id, plan_id, plan_name, billing_cycle, status, starts_at, ends_at, grace_ends_at,
          max_students, max_staff, storage_limit_mb, allowed_modules_json, expired_mode, white_label_enabled, updated_at
        ) VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))`
      )
      .run(
        createdSchoolId,
        plan.id,
        plan.code,
        plan.billing_period,
        startsAt,
        endsAt,
        graceEndsAt,
        plan.max_students,
        plan.max_staff,
        plan.storage_limit_mb,
        plan.allowed_modules_json,
        plan.expired_mode
      );
    const subscriptionId = Number(subRes.lastInsertRowid);

    syncModuleSettingsFromPlan(createdSchoolId, plan.allowed_modules_json);

    const uRes = db
      .prepare(
        `INSERT INTO users (school_id, full_name, email, phone, password_hash, role, language, is_active)
         VALUES (?, ?, ?, ?, ?, 'school_owner', ?, 1)`
      )
      .run(
        createdSchoolId,
        String(app.admin_full_name).trim(),
        cleanEmail,
        String(app.admin_phone || '').trim(),
        String(app.admin_password_hash),
        app.language === 'fr' ? 'fr' : 'en'
      );
    const ownerUserId = Number(uRes.lastInsertRowid);

    seedStandardSchoolStructure(createdSchoolId, cleanCurrency);

    if (paymentSubmissionId) {
      const subRow = db
        .prepare(`SELECT id, amount_submitted FROM saas_payment_submissions WHERE id = ? AND application_id = ?`)
        .get(paymentSubmissionId, applicationId) as { id: number; amount_submitted: number } | undefined;
      if (subRow) {
        db.prepare(
          `UPDATE saas_payment_submissions SET
            school_id = ?,
            status = 'APPROVED',
            confirmed_amount = ?,
            reviewer_notes = ?,
            verified_by = ?,
            verified_at = datetime('now')
           WHERE id = ?`
        ).run(
          createdSchoolId,
          confirmedAmount !== undefined ? Number(confirmedAmount) : subRow.amount_submitted,
          adminNotes,
          reviewerId,
          subRow.id
        );
      }
    }

    db.prepare(
      `UPDATE saas_school_applications SET
        status = 'ACTIVE',
        assigned_school_id = ?,
        admin_notes = ?,
        reviewed_by = ?,
        reviewed_at = datetime('now'),
        activated_at = datetime('now'),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(createdSchoolId, adminNotes, reviewerId, applicationId);

    db.prepare(
      `INSERT INTO saas_subscription_history (school_id, plan_id, action, starts_at, ends_at, notes, actor_user_id)
       VALUES (?, ?, 'ACTIVATED', ?, ?, ?, ?)`
    ).run(
      createdSchoolId,
      plan.id,
      startsAt,
      endsAt,
      `Activated from application ${String(app.application_number)}. ${adminNotes}`.trim(),
      reviewerId
    );

    logAudit({
      schoolId: createdSchoolId,
      actorUserId: reviewerId,
      entityType: 'saas_application',
      entityId: applicationId,
      action: 'SAAS_SCHOOL_ACTIVATED',
      details: {
        applicationNumber: app.application_number,
        planCode: plan.code,
        slug,
        confirmedAmount,
      },
      ipAddress,
    });

    return { schoolId: createdSchoolId, slug, subscriptionId, ownerUserId };
  })();
}

export function generateSaasAppNumber(): string {
  const year = new Date().getFullYear();
  return `SAAS-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export function generateSaasSubmissionRef(): string {
  const year = new Date().getFullYear();
  return `SPAY-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}
