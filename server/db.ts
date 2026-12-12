import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const STORAGE_BASE_DIR = path.resolve(process.cwd(), 'private_storage');
export const DOCUMENTS_DIR = path.join(STORAGE_BASE_DIR, 'documents');
export const PROOFS_DIR = path.join(STORAGE_BASE_DIR, 'proofs');
export const RECEIPTS_DIR = path.join(STORAGE_BASE_DIR, 'receipts');
export const BRANDING_DIR = path.join(STORAGE_BASE_DIR, 'branding');
export const SIGNATURES_DIR = path.join(STORAGE_BASE_DIR, 'signatures');
export const SCANNER_DIR = path.join(STORAGE_BASE_DIR, 'scanner_uploads');
export const SAAS_PROOFS_DIR = path.join(STORAGE_BASE_DIR, 'saas_proofs');
export const DEV_PROOFS_DIR = path.join(STORAGE_BASE_DIR, 'dev_proofs');

for (const dir of [
  STORAGE_BASE_DIR,
  DOCUMENTS_DIR,
  PROOFS_DIR,
  RECEIPTS_DIR,
  BRANDING_DIR,
  SIGNATURES_DIR,
  SCANNER_DIR,
  SAAS_PROOFS_DIR,
  DEV_PROOFS_DIR,
]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const DB_PATH = path.join(DATA_DIR, 'krr_global.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schools (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      slogan TEXT DEFAULT '',
      logo_url TEXT DEFAULT '',
      country TEXT NOT NULL DEFAULT 'CM',
      currency TEXT NOT NULL DEFAULT 'XAF',
      timezone TEXT NOT NULL DEFAULT 'Africa/Douala',
      address TEXT DEFAULT '',
      city TEXT DEFAULT '',
      region TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      website TEXT DEFAULT '',
      registration_number TEXT DEFAULT '',
      tax_id TEXT DEFAULT '',
      receipt_declaration TEXT DEFAULT 'This receipt acknowledges the payment amount stated above, as reviewed and confirmed by the authorized school administration. It is an official record of the confirmed payment and should be retained for future reference.',
      authorized_signatory_name TEXT DEFAULT '',
      authorized_signatory_title TEXT DEFAULT 'School Bursar',
      white_label_footer INTEGER NOT NULL DEFAULT 1,
      seo_title TEXT DEFAULT '',
      seo_description TEXT DEFAULT '',
      seo_keywords TEXT DEFAULT '',
      public_description TEXT DEFAULT '',
      academic_programmes TEXT DEFAULT '',
      facilities TEXT DEFAULT '',
      faqs_json TEXT DEFAULT '[]',
      subscription_plan TEXT NOT NULL DEFAULT 'STANDARD',
      subscription_status TEXT NOT NULL DEFAULT 'ACTIVE',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS school_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      plan_name TEXT NOT NULL,
      billing_cycle TEXT NOT NULL DEFAULT 'ANNUAL',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      starts_at TEXT NOT NULL DEFAULT (datetime('now')),
      ends_at TEXT,
      max_students INTEGER NOT NULL DEFAULT 1000,
      white_label_enabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN (
        'platform_super_admin',
        'school_owner',
        'principal',
        'bursar',
        'accountant',
        'admissions_officer',
        'teacher',
        'parent',
        'student'
      )),
      language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'fr')),
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      ip_address TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS academic_years (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      is_current INTEGER NOT NULL DEFAULT 0,
      UNIQUE(school_id, name)
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      section TEXT DEFAULT 'General',
      level_order INTEGER NOT NULL DEFAULT 1,
      min_promotion_average REAL NOT NULL DEFAULT 10.0,
      UNIQUE(school_id, academic_year_id, name, section)
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      coefficient REAL NOT NULL DEFAULT 1.0,
      UNIQUE(school_id, code)
    );

    CREATE TABLE IF NOT EXISTS teacher_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      teacher_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      UNIQUE(school_id, teacher_user_id, class_id, subject_id, academic_year_id)
    );

    CREATE TABLE IF NOT EXISTS parents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      whatsapp_number TEXT DEFAULT '',
      address TEXT DEFAULT '',
      emergency_contact TEXT DEFAULT '',
      email_opt_in INTEGER NOT NULL DEFAULT 1,
      whatsapp_opt_in INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS admissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
      application_number TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
        'DRAFT',
        'SUBMITTED',
        'UNDER_REVIEW',
        'CORRECTION_REQUESTED',
        'APPROVED',
        'REJECTED',
        'ENROLLED'
      )),
      student_full_name TEXT NOT NULL,
      date_of_birth TEXT DEFAULT '',
      gender TEXT DEFAULT '',
      nationality TEXT DEFAULT '',
      previous_school TEXT DEFAULT '',
      previous_academic_year TEXT DEFAULT '',
      previous_class TEXT DEFAULT '',
      requested_class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      parent_full_name TEXT NOT NULL,
      telephone TEXT NOT NULL,
      email TEXT NOT NULL,
      residential_address TEXT DEFAULT '',
      emergency_contact TEXT DEFAULT '',
      rejection_reason TEXT DEFAULT '',
      correction_note TEXT DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      history_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      admission_id INTEGER REFERENCES admissions(id) ON DELETE CASCADE,
      student_id INTEGER,
      owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL CHECK (doc_type IN (
        'STUDENT_PHOTO',
        'REPORT_CARD',
        'BIRTH_CERTIFICATE',
        'ADMISSION_EXTRA',
        'PAYMENT_PROOF'
      )),
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ocr_extractions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      admission_id INTEGER REFERENCES admissions(id) ON DELETE CASCADE,
      student_id INTEGER,
      provider TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      raw_json TEXT NOT NULL DEFAULT '{}',
      extracted_student_name TEXT DEFAULT '',
      extracted_academic_year TEXT DEFAULT '',
      extracted_class TEXT DEFAULT '',
      extracted_average REAL,
      extracted_subjects_json TEXT NOT NULL DEFAULT '[]',
      uncertain_flags_json TEXT NOT NULL DEFAULT '[]',
      promotion_eligible INTEGER,
      comparison_notes TEXT DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (verification_status IN (
        'PENDING_REVIEW',
        'VERIFIED',
        'REJECTED',
        'CLARIFICATION_REQUESTED'
      )),
      verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      verified_at TEXT,
      corrected_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE RESTRICT,
      admission_id INTEGER REFERENCES admissions(id) ON DELETE SET NULL,
      student_reg_no TEXT NOT NULL,
      full_name TEXT NOT NULL,
      date_of_birth TEXT DEFAULT '',
      gender TEXT DEFAULT '',
      nationality TEXT DEFAULT '',
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN (
        'ACTIVE',
        'PROMOTED',
        'REPEATED',
        'TRANSFERRED',
        'GRADUATED'
      )),
      photo_document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, student_reg_no)
    );

    CREATE TABLE IF NOT EXISTS academic_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      term TEXT NOT NULL,
      ca_score REAL NOT NULL DEFAULT 0,
      exam_score REAL NOT NULL DEFAULT 0,
      total_score REAL NOT NULL DEFAULT 0,
      grade_letter TEXT DEFAULT '',
      remarks TEXT DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 0,
      recorded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, student_id, academic_year_id, subject_id, term)
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      attendance_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED')),
      note TEXT DEFAULT '',
      recorded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      UNIQUE(school_id, student_id, attendance_date)
    );

    CREATE TABLE IF NOT EXISTS academic_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      from_class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      to_class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      action TEXT NOT NULL CHECK (action IN ('ENROLLED', 'PROMOTED', 'REPEATED', 'TRANSFERRED', 'GRADUATED')),
      average_score REAL,
      notes TEXT DEFAULT '',
      recorded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fee_structures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'TUITION',
      title TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount >= 0),
      currency TEXT NOT NULL DEFAULT 'XAF',
      due_date TEXT NOT NULL,
      is_mandatory INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS student_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      invoice_number TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'TUITION',
      total_amount REAL NOT NULL CHECK (total_amount >= 0),
      confirmed_paid REAL NOT NULL DEFAULT 0 CHECK (confirmed_paid >= 0),
      status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'CANCELLED')),
      due_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS installment_policies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      min_initial_payment_pct REAL NOT NULL DEFAULT 30,
      num_installments INTEGER NOT NULL DEFAULT 3,
      min_installment_amount REAL NOT NULL DEFAULT 10000,
      max_period_days INTEGER NOT NULL DEFAULT 180,
      grace_days INTEGER NOT NULL DEFAULT 5,
      late_fee_policy TEXT DEFAULT 'Administrative follow-up after grace period.',
      allow_custom_dates INTEGER NOT NULL DEFAULT 1,
      reminder_days_json TEXT NOT NULL DEFAULT '[30,14,7,3,1,0,-1,-7]',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS installment_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL REFERENCES student_invoices(id) ON DELETE CASCADE,
      policy_id INTEGER REFERENCES installment_policies(id) ON DELETE SET NULL,
      total_amount REAL NOT NULL,
      initial_payment REAL NOT NULL DEFAULT 0,
      num_installments INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'PROPOSED' CHECK (status IN ('PROPOSED', 'APPROVED', 'ACTIVE', 'COMPLETED', 'REJECTED')),
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS installment_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      plan_id INTEGER NOT NULL REFERENCES installment_plans(id) ON DELETE CASCADE,
      installment_number INTEGER NOT NULL,
      amount_due REAL NOT NULL,
      amount_paid REAL NOT NULL DEFAULT 0,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PARTIAL', 'PAID', 'OVERDUE', 'WAIVED')),
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS school_payment_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      method TEXT NOT NULL CHECK (method IN ('MTN_MOMO', 'ORANGE_MONEY')),
      account_holder_name TEXT NOT NULL,
      phone_number TEXT NOT NULL,
      instructions TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 0,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, method)
    );

    CREATE TABLE IF NOT EXISTS payment_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL REFERENCES student_invoices(id) ON DELETE CASCADE,
      installment_schedule_id INTEGER REFERENCES installment_schedules(id) ON DELETE SET NULL,
      parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE RESTRICT,
      submission_ref TEXT NOT NULL UNIQUE,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('MTN_MOMO', 'ORANGE_MONEY')),
      amount_submitted REAL NOT NULL CHECK (amount_submitted > 0),
      sender_number TEXT NOT NULL,
      receiving_account_number TEXT NOT NULL,
      transaction_ref TEXT NOT NULL,
      transaction_date TEXT NOT NULL,
      transaction_time TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PENDING_ADMINISTRATOR_VERIFICATION' CHECK (status IN (
        'PENDING_ADMINISTRATOR_VERIFICATION',
        'CONFIRMED',
        'REJECTED',
        'ADDITIONAL_EVIDENCE_REQUIRED',
        'FLAGGED_INVESTIGATION'
      )),
      submitted_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_proofs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      submission_id INTEGER NOT NULL REFERENCES payment_submissions(id) ON DELETE CASCADE,
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      submission_id INTEGER NOT NULL REFERENCES payment_submissions(id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK (action IN ('CONFIRM', 'REJECT', 'REQUEST_EVIDENCE', 'FLAG')),
      reason_or_note TEXT DEFAULT '',
      confirmed_amount REAL,
      verified_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      verified_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      submission_id INTEGER NOT NULL UNIQUE REFERENCES payment_submissions(id) ON DELETE RESTRICT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      transaction_ref TEXT NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('MTN_MOMO', 'ORANGE_MONEY')),
      amount_confirmed REAL NOT NULL CHECK (amount_confirmed > 0),
      currency TEXT NOT NULL DEFAULT 'XAF',
      confirmed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      confirmed_at TEXT NOT NULL DEFAULT (datetime('now')),
      status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'REVERSED', 'REFUNDED')),
      UNIQUE(school_id, payment_method, transaction_ref)
    );

    CREATE TABLE IF NOT EXISTS payment_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      transaction_id INTEGER NOT NULL REFERENCES payment_transactions(id) ON DELETE RESTRICT,
      invoice_id INTEGER NOT NULL REFERENCES student_invoices(id) ON DELETE RESTRICT,
      installment_schedule_id INTEGER REFERENCES installment_schedules(id) ON DELETE RESTRICT,
      amount_allocated REAL NOT NULL CHECK (amount_allocated > 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS financial_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      transaction_id INTEGER REFERENCES payment_transactions(id) ON DELETE RESTRICT,
      entry_type TEXT NOT NULL CHECK (entry_type IN (
        'INVOICE_DEBIT',
        'CONFIRMED_PAYMENT_CREDIT',
        'REVERSAL_DEBIT',
        'REFUND_DEBIT'
      )),
      amount REAL NOT NULL,
      previous_balance REAL NOT NULL,
      new_balance REAL NOT NULL,
      reference TEXT NOT NULL,
      description TEXT NOT NULL,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS official_receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      transaction_id INTEGER NOT NULL UNIQUE REFERENCES payment_transactions(id) ON DELETE RESTRICT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      receipt_number TEXT NOT NULL UNIQUE,
      verification_code TEXT NOT NULL UNIQUE,
      qr_payload TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL,
      amount_in_words TEXT NOT NULL,
      previous_balance REAL NOT NULL,
      remaining_balance REAL NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      status TEXT NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED', 'REVERSED', 'REFUNDED')),
      pdf_stored_filename TEXT NOT NULL,
      issued_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      issued_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS receipt_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_id INTEGER NOT NULL REFERENCES official_receipts(id) ON DELETE CASCADE,
      verified_at TEXT NOT NULL DEFAULT (datetime('now')),
      verifier_ip TEXT DEFAULT '',
      result TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS refund_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      original_transaction_id INTEGER NOT NULL REFERENCES payment_transactions(id) ON DELETE RESTRICT,
      original_receipt_id INTEGER NOT NULL REFERENCES official_receipts(id) ON DELETE RESTRICT,
      amount REAL NOT NULL CHECK (amount > 0),
      reason TEXT NOT NULL,
      record_type TEXT NOT NULL CHECK (record_type IN ('REVERSAL', 'REFUND')),
      processed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      processed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email_reminders INTEGER NOT NULL DEFAULT 1,
      whatsapp_reminders INTEGER NOT NULL DEFAULT 1,
      payment_alerts INTEGER NOT NULL DEFAULT 1,
      academic_alerts INTEGER NOT NULL DEFAULT 1,
      UNIQUE(school_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS scheduled_reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      installment_schedule_id INTEGER NOT NULL REFERENCES installment_schedules(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK (channel IN ('EMAIL', 'WHATSAPP')),
      trigger_type TEXT NOT NULL,
      scheduled_for TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'SENT', 'FAILED', 'CANCELLED', 'AWAITING_CREDENTIALS')),
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT DEFAULT '',
      sent_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(installment_schedule_id, channel, trigger_type)
    );

    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      provider_response TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS whatsapp_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      recipient_phone TEXT NOT NULL,
      template_name TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      provider_response TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      is_public INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_configurations (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS education_systems (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      code TEXT NOT NULL CHECK (code IN ('ANGLOPHONE', 'FRANCOPHONE')),
      name_en TEXT NOT NULL,
      name_fr TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(school_id, code)
    );

    CREATE TABLE IF NOT EXISTS education_pathways (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      system_code TEXT NOT NULL CHECK (system_code IN ('ANGLOPHONE', 'FRANCOPHONE')),
      pathway_type TEXT NOT NULL CHECK (pathway_type IN ('GENERAL', 'TECHNICAL')),
      code TEXT NOT NULL,
      name_en TEXT NOT NULL,
      name_fr TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_fr TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, code)
    );

    CREATE TABLE IF NOT EXISTS school_fee_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
      snapshot_json TEXT NOT NULL DEFAULT '{}',
      notes TEXT DEFAULT '',
      published_at TEXT,
      published_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_fee_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      education_system TEXT DEFAULT '',
      pathway_type TEXT DEFAULT '',
      student_category TEXT DEFAULT 'NEW',
      fee_items_json TEXT NOT NULL DEFAULT '[]',
      installment_policy_json TEXT DEFAULT '{}',
      total_billed REAL NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fee_discounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      discount_type TEXT NOT NULL CHECK (discount_type IN ('SIBLING', 'SCHOLARSHIP', 'STAFF_CHILD', 'EXEMPTION', 'SPECIAL_ARRANGEMENT')),
      value_type TEXT NOT NULL CHECK (value_type IN ('PERCENTAGE', 'FIXED')),
      value_amount REAL NOT NULL CHECK (value_amount >= 0),
      applies_to_category TEXT DEFAULT 'ALL',
      description TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fee_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL REFERENCES student_invoices(id) ON DELETE CASCADE,
      discount_id INTEGER REFERENCES fee_discounts(id) ON DELETE SET NULL,
      adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('DISCOUNT', 'EXEMPTION', 'WAIVER', 'SURCHARGE', 'CORRECTION')),
      amount_delta REAL NOT NULL,
      previous_total REAL NOT NULL,
      new_total REAL NOT NULL,
      reason TEXT NOT NULL,
      effective_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
      requested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS school_branding_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      asset_type TEXT NOT NULL CHECK (asset_type IN (
        'MAIN_LOGO',
        'ALT_LOGO',
        'LIGHT_LOGO',
        'DARK_LOGO',
        'FAVICON',
        'APP_ICON',
        'STAMP',
        'LETTERHEAD',
        'BANNER'
      )),
      stored_filename TEXT NOT NULL UNIQUE,
      original_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS administrator_signatures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      admin_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      admin_full_name TEXT NOT NULL,
      official_designation TEXT NOT NULL,
      signature_mode TEXT NOT NULL CHECK (signature_mode IN ('UPLOAD', 'DRAWN')),
      stored_filename TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      stamp_asset_id INTEGER REFERENCES school_branding_assets(id) ON DELETE SET NULL,
      version INTEGER NOT NULL DEFAULT 1,
      signature_date TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deactivated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS receipt_signature_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      receipt_id INTEGER NOT NULL UNIQUE REFERENCES official_receipts(id) ON DELETE CASCADE,
      transaction_id INTEGER NOT NULL REFERENCES payment_transactions(id) ON DELETE RESTRICT,
      approving_admin_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      approving_admin_name TEXT NOT NULL,
      approving_admin_designation TEXT NOT NULL,
      signature_config_id INTEGER REFERENCES administrator_signatures(id) ON DELETE RESTRICT,
      signature_version INTEGER,
      signature_snapshot_filename TEXT DEFAULT '',
      stamp_snapshot_filename TEXT DEFAULT '',
      document_sha256 TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'VALID',
      issued_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS school_public_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      page_type TEXT NOT NULL DEFAULT 'CUSTOM',
      title_en TEXT NOT NULL,
      title_fr TEXT DEFAULT '',
      summary_en TEXT DEFAULT '',
      summary_fr TEXT DEFAULT '',
      body_en TEXT DEFAULT '',
      body_fr TEXT DEFAULT '',
      seo_title TEXT DEFAULT '',
      seo_description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('DRAFT', 'PUBLISHED', 'SCHEDULED', 'ARCHIVED')),
      scheduled_at TEXT,
      show_in_nav INTEGER NOT NULL DEFAULT 1,
      show_in_footer INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 10,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, slug)
    );

    CREATE TABLE IF NOT EXISTS website_advertising_settings (
      school_id INTEGER PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      adsense_publisher_id TEXT DEFAULT '',
      auto_ads_enabled INTEGER NOT NULL DEFAULT 0,
      ads_enabled INTEGER NOT NULL DEFAULT 0,
      ad_units_json TEXT NOT NULL DEFAULT '{}',
      placements_json TEXT NOT NULL DEFAULT '{"header":false,"sidebar":true,"in_content":false,"footer":false}',
      show_desktop INTEGER NOT NULL DEFAULT 1,
      show_mobile INTEGER NOT NULL DEFAULT 1,
      ads_txt_content TEXT DEFAULT '',
      cookie_consent_enabled INTEGER NOT NULL DEFAULT 1,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS technical_trades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      system_code TEXT NOT NULL CHECK (system_code IN ('ANGLOPHONE', 'FRANCOPHONE')),
      code TEXT NOT NULL,
      name_en TEXT NOT NULL,
      name_fr TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_fr TEXT DEFAULT '',
      practical_focus TEXT DEFAULT '',
      exam_board TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, system_code, code)
    );

    CREATE TABLE IF NOT EXISTS education_streams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      system_code TEXT NOT NULL CHECK (system_code IN ('ANGLOPHONE', 'FRANCOPHONE')),
      pathway_type TEXT NOT NULL DEFAULT 'GENERAL' CHECK (pathway_type IN ('GENERAL', 'TECHNICAL')),
      stream_category TEXT NOT NULL DEFAULT 'STREAM' CHECK (stream_category IN ('STREAM', 'SERIES')),
      code TEXT NOT NULL,
      name_en TEXT NOT NULL,
      name_fr TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_fr TEXT DEFAULT '',
      min_electives INTEGER NOT NULL DEFAULT 0,
      max_electives INTEGER NOT NULL DEFAULT 4,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, system_code, code)
    );

    CREATE TABLE IF NOT EXISTS curriculum_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      version INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
      copied_from_version_id INTEGER REFERENCES curriculum_versions(id) ON DELETE SET NULL,
      notes TEXT DEFAULT '',
      published_at TEXT,
      published_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subject_elective_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      education_system TEXT DEFAULT 'ANGLOPHONE',
      trade_id INTEGER REFERENCES technical_trades(id) ON DELETE CASCADE,
      stream_id INTEGER REFERENCES education_streams(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
      name_en TEXT NOT NULL,
      name_fr TEXT DEFAULT '',
      min_select INTEGER NOT NULL DEFAULT 0,
      max_select INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS class_subject_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      curriculum_version_id INTEGER REFERENCES curriculum_versions(id) ON DELETE SET NULL,
      education_system TEXT DEFAULT 'ANGLOPHONE',
      pathway_type TEXT DEFAULT 'GENERAL',
      trade_id INTEGER REFERENCES technical_trades(id) ON DELETE CASCADE,
      stream_id INTEGER REFERENCES education_streams(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      is_compulsory INTEGER NOT NULL DEFAULT 1,
      elective_group_id INTEGER REFERENCES subject_elective_groups(id) ON DELETE SET NULL,
      prerequisite_subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      coefficient REAL NOT NULL DEFAULT 1.0,
      credit_hours REAL NOT NULL DEFAULT 2.0,
      ca_weight_pct REAL NOT NULL DEFAULT 30.0,
      practical_weight_pct REAL NOT NULL DEFAULT 0.0,
      exam_weight_pct REAL NOT NULL DEFAULT 70.0,
      max_score REAL NOT NULL DEFAULT 20.0,
      passing_mark REAL NOT NULL DEFAULT 10.0,
      has_practical INTEGER NOT NULL DEFAULT 0,
      exam_format TEXT DEFAULT 'WRITTEN',
      assessment_title TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_subject_enrolments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      assignment_id INTEGER REFERENCES class_subject_assignments(id) ON DELETE SET NULL,
      curriculum_version_id INTEGER REFERENCES curriculum_versions(id) ON DELETE SET NULL,
      enrolment_type TEXT NOT NULL DEFAULT 'COMPULSORY' CHECK (enrolment_type IN ('COMPULSORY', 'ELECTIVE')),
      subject_name_snapshot TEXT DEFAULT '',
      subject_code_snapshot TEXT DEFAULT '',
      coefficient_snapshot REAL NOT NULL DEFAULT 1.0,
      ca_weight_pct REAL NOT NULL DEFAULT 30.0,
      practical_weight_pct REAL NOT NULL DEFAULT 0.0,
      exam_weight_pct REAL NOT NULL DEFAULT 70.0,
      has_practical INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DROPPED', 'COMPLETED')),
      enrolled_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, student_id, academic_year_id, subject_id)
    );

    CREATE TABLE IF NOT EXISTS practical_assessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      term TEXT NOT NULL,
      assessment_title TEXT NOT NULL,
      max_score REAL NOT NULL DEFAULT 20.0,
      score REAL NOT NULL DEFAULT 0.0,
      remarks TEXT DEFAULT '',
      assessed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      assessed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS report_card_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      term TEXT NOT NULL,
      verification_code TEXT NOT NULL UNIQUE,
      qr_payload TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      snapshot_hash TEXT NOT NULL,
      document_sha256 TEXT DEFAULT '',
      weighted_average REAL NOT NULL DEFAULT 0,
      total_coefficient REAL NOT NULL DEFAULT 0,
      subject_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'VALID' CHECK (status IN ('VALID', 'REVOKED')),
      revoked_reason TEXT DEFAULT '',
      issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      issued_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, student_id, academic_year_id, term)
    );

    CREATE TABLE IF NOT EXISTS report_card_scanner_configs (
      school_id INTEGER PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      scanner_enabled INTEGER NOT NULL DEFAULT 1,
      allow_public_qr_verification INTEGER NOT NULL DEFAULT 1,
      require_verification_code_for_internal INTEGER NOT NULL DEFAULT 1,
      check_arithmetic_consistency INTEGER NOT NULL DEFAULT 1,
      detect_visual_tampering INTEGER NOT NULL DEFAULT 1,
      require_stamp_and_signature INTEGER NOT NULL DEFAULT 1,
      detect_duplicate_file_hash INTEGER NOT NULL DEFAULT 1,
      strict_student_name_match INTEGER NOT NULL DEFAULT 1,
      max_subject_score REAL NOT NULL DEFAULT 20.0,
      min_passing_average REAL NOT NULL DEFAULT 10.0,
      average_tolerance REAL NOT NULL DEFAULT 0.35,
      auto_authentic_threshold INTEGER NOT NULL DEFAULT 80,
      fraud_flag_threshold INTEGER NOT NULL DEFAULT 50,
      issuer_declaration TEXT DEFAULT 'Issued officially by the School Administration. Verify authenticity via the printed QR code or verification portal.',
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS report_card_scans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      scanned_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      admission_id INTEGER REFERENCES admissions(id) ON DELETE SET NULL,
      student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
      matched_record_id INTEGER REFERENCES report_card_records(id) ON DELETE SET NULL,
      scan_source TEXT NOT NULL DEFAULT 'UPLOAD' CHECK (scan_source IN ('UPLOAD', 'CAMERA', 'QR_CODE', 'ADMISSION_DOC')),
      original_filename TEXT DEFAULT '',
      stored_filename TEXT DEFAULT '',
      file_sha256 TEXT DEFAULT '',
      entered_verification_code TEXT DEFAULT '',
      extracted_verification_code TEXT DEFAULT '',
      extracted_student_name TEXT DEFAULT '',
      extracted_school_name TEXT DEFAULT '',
      extracted_academic_year TEXT DEFAULT '',
      extracted_term TEXT DEFAULT '',
      extracted_class_level TEXT DEFAULT '',
      claimed_average REAL,
      recomputed_average REAL,
      extracted_subjects_json TEXT DEFAULT '[]',
      checks_json TEXT DEFAULT '[]',
      fraud_flags_json TEXT DEFAULT '[]',
      trust_score INTEGER NOT NULL DEFAULT 0,
      verdict TEXT NOT NULL CHECK (verdict IN ('AUTHENTIC', 'SUSPICIOUS_REVIEW', 'FRAUD_DETECTED', 'UNVERIFIED_EXTERNAL')),
      review_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (review_status IN ('PENDING', 'CONFIRMED_LEGITIMATE', 'CONFIRMED_FRAUD')),
      review_notes TEXT DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_students_school ON students(school_id);
    CREATE INDEX IF NOT EXISTS idx_admissions_school ON admissions(school_id, status);
    CREATE INDEX IF NOT EXISTS idx_submissions_school_status ON payment_submissions(school_id, status);
    CREATE INDEX IF NOT EXISTS idx_invoices_student ON student_invoices(school_id, student_id);
    CREATE INDEX IF NOT EXISTS idx_reminders_due ON scheduled_reminders(status, scheduled_for);
    CREATE INDEX IF NOT EXISTS idx_pathways_school ON education_pathways(school_id, system_code);
    CREATE INDEX IF NOT EXISTS idx_fee_snapshots_student ON student_fee_snapshots(school_id, student_id);
    CREATE INDEX IF NOT EXISTS idx_branding_school ON school_branding_assets(school_id, asset_type, is_active);
    CREATE INDEX IF NOT EXISTS idx_pages_school ON school_public_pages(school_id, status, sort_order);
    CREATE INDEX IF NOT EXISTS idx_trades_school ON technical_trades(school_id, system_code, is_active);
    CREATE INDEX IF NOT EXISTS idx_streams_school ON education_streams(school_id, system_code, stream_category, is_active);
    CREATE INDEX IF NOT EXISTS idx_curr_assign_school ON class_subject_assignments(school_id, academic_year_id, trade_id, stream_id, class_id);
    CREATE INDEX IF NOT EXISTS idx_stu_subj_enrol ON student_subject_enrolments(school_id, student_id, academic_year_id);
    CREATE INDEX IF NOT EXISTS idx_rc_records_code ON report_card_records(school_id, verification_code);
    CREATE INDEX IF NOT EXISTS idx_rc_scans_school ON report_card_scans(school_id, created_at DESC);
  `);

  // Safe incremental column extensions on existing tables (zero data loss)
  ensureColumn('schools', 'short_name', "TEXT DEFAULT ''");
  ensureColumn('schools', 'legal_name', "TEXT DEFAULT ''");
  ensureColumn('schools', 'school_type', "TEXT DEFAULT 'Comprehensive'");
  ensureColumn('schools', 'education_systems_json', `TEXT DEFAULT '["ANGLOPHONE","FRANCOPHONE"]'`);
  ensureColumn('schools', 'education_pathways_json', `TEXT DEFAULT '["GENERAL","TECHNICAL"]'`);
  ensureColumn('schools', 'authorization_ref', "TEXT DEFAULT ''");
  ensureColumn('schools', 'postal_address', "TEXT DEFAULT ''");
  ensureColumn('schools', 'division', "TEXT DEFAULT ''");
  ensureColumn('schools', 'gps_location', "TEXT DEFAULT ''");
  ensureColumn('schools', 'secondary_phone', "TEXT DEFAULT ''");
  ensureColumn('schools', 'whatsapp_contact', "TEXT DEFAULT ''");
  ensureColumn('schools', 'admissions_email', "TEXT DEFAULT ''");
  ensureColumn('schools', 'finance_email', "TEXT DEFAULT ''");
  ensureColumn('schools', 'admin_email', "TEXT DEFAULT ''");
  ensureColumn('schools', 'social_links_json', "TEXT DEFAULT '{}'");
  ensureColumn('schools', 'opening_hours', "TEXT DEFAULT ''");
  ensureColumn('schools', 'default_language', "TEXT DEFAULT 'en'");
  ensureColumn('schools', 'available_languages_json', `TEXT DEFAULT '["en","fr"]'`);
  ensureColumn('schools', 'copyright_text', "TEXT DEFAULT ''");
  ensureColumn('schools', 'copyright_year_auto', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('schools', 'footer_description', "TEXT DEFAULT ''");
  ensureColumn('schools', 'quick_links_json', "TEXT DEFAULT '[]'");
  ensureColumn('schools', 'main_nav_json', "TEXT DEFAULT '[]'");
  ensureColumn('schools', 'footer_nav_json', "TEXT DEFAULT '[]'");
  ensureColumn('schools', 'emergency_contact_info', "TEXT DEFAULT ''");
  ensureColumn('schools', 'favicon_url', "TEXT DEFAULT ''");

  ensureColumn('classes', 'education_system', "TEXT DEFAULT 'ANGLOPHONE'");
  ensureColumn('classes', 'pathway_type', "TEXT DEFAULT 'GENERAL'");
  ensureColumn('classes', 'pathway_id', 'INTEGER REFERENCES education_pathways(id) ON DELETE SET NULL');
  ensureColumn('classes', 'trade_id', 'INTEGER REFERENCES technical_trades(id) ON DELETE SET NULL');
  ensureColumn('classes', 'stream_id', 'INTEGER REFERENCES education_streams(id) ON DELETE SET NULL');
  ensureColumn('classes', 'level_code', "TEXT DEFAULT ''");
  ensureColumn('classes', 'name_en', "TEXT DEFAULT ''");
  ensureColumn('classes', 'name_fr', "TEXT DEFAULT ''");
  ensureColumn('classes', 'stream', "TEXT DEFAULT ''");
  ensureColumn('classes', 'capacity', 'INTEGER NOT NULL DEFAULT 60');
  ensureColumn('classes', 'department', "TEXT DEFAULT ''");
  ensureColumn('classes', 'class_teacher_user_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  ensureColumn('classes', 'exam_category', "TEXT DEFAULT ''");
  ensureColumn('classes', 'next_class_id', 'INTEGER');
  ensureColumn('classes', 'admission_eligible', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('classes', 'is_active', 'INTEGER NOT NULL DEFAULT 1');

  ensureColumn('subjects', 'name_en', "TEXT DEFAULT ''");
  ensureColumn('subjects', 'name_fr', "TEXT DEFAULT ''");
  ensureColumn('subjects', 'description_en', "TEXT DEFAULT ''");
  ensureColumn('subjects', 'description_fr', "TEXT DEFAULT ''");
  ensureColumn('subjects', 'subject_type', "TEXT DEFAULT 'CORE'");
  ensureColumn('subjects', 'department', "TEXT DEFAULT ''");
  ensureColumn('subjects', 'default_has_practical', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('subjects', 'is_active', 'INTEGER NOT NULL DEFAULT 1');

  ensureColumn('teacher_assignments', 'trade_id', 'INTEGER REFERENCES technical_trades(id) ON DELETE SET NULL');
  ensureColumn('teacher_assignments', 'stream_id', 'INTEGER REFERENCES education_streams(id) ON DELETE SET NULL');
  ensureColumn('teacher_assignments', 'is_active', 'INTEGER NOT NULL DEFAULT 1');

  ensureColumn('fee_structures', 'education_system', "TEXT DEFAULT ''");
  ensureColumn('fee_structures', 'pathway_type', "TEXT DEFAULT ''");
  ensureColumn('fee_structures', 'pathway_id', 'INTEGER REFERENCES education_pathways(id) ON DELETE SET NULL');
  ensureColumn('fee_structures', 'trade_id', 'INTEGER REFERENCES technical_trades(id) ON DELETE SET NULL');
  ensureColumn('fee_structures', 'stream_id', 'INTEGER REFERENCES education_streams(id) ON DELETE SET NULL');
  ensureColumn('fee_structures', 'class_ids_json', "TEXT DEFAULT '[]'");
  ensureColumn('fee_structures', 'description', "TEXT DEFAULT ''");
  ensureColumn('fee_structures', 'student_category', "TEXT DEFAULT 'ALL'");
  ensureColumn('fee_structures', 'effective_start_date', "TEXT DEFAULT ''");
  ensureColumn('fee_structures', 'expiry_date', "TEXT DEFAULT ''");
  ensureColumn('fee_structures', 'is_active', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('fee_structures', 'schedule_id', 'INTEGER REFERENCES school_fee_schedules(id) ON DELETE SET NULL');
  ensureColumn('fee_structures', 'created_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  ensureColumn('fee_structures', 'updated_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  ensureColumn('fee_structures', 'updated_at', "TEXT DEFAULT ''");

  ensureColumn('installment_policies', 'class_id', 'INTEGER REFERENCES classes(id) ON DELETE SET NULL');
  ensureColumn('installment_policies', 'education_system', "TEXT DEFAULT ''");
  ensureColumn('installment_policies', 'pathway_type', "TEXT DEFAULT ''");
  ensureColumn('installment_policies', 'first_installment_amount', 'REAL');
  ensureColumn('installment_policies', 'subsequent_installment_amounts_json', "TEXT DEFAULT '[]'");
  ensureColumn('installment_policies', 'installment_percentages_json', "TEXT DEFAULT '[]'");
  ensureColumn('installment_policies', 'payment_deadlines_json', "TEXT DEFAULT '[]'");
  ensureColumn('installment_policies', 'allow_partial_payments', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('installment_policies', 'registration_paid_separately', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('installment_policies', 'admission_conditional_on_payment', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('installment_policies', 'updated_at', "TEXT DEFAULT ''");

  ensureColumn('admissions', 'education_system', "TEXT DEFAULT ''");
  ensureColumn('admissions', 'pathway_type', "TEXT DEFAULT ''");
  ensureColumn('admissions', 'trade_id', 'INTEGER REFERENCES technical_trades(id) ON DELETE SET NULL');
  ensureColumn('admissions', 'stream_id', 'INTEGER REFERENCES education_streams(id) ON DELETE SET NULL');
  ensureColumn('admissions', 'student_category', "TEXT DEFAULT 'NEW'");
  ensureColumn('admissions', 'selected_elective_ids_json', "TEXT DEFAULT '[]'");

  ensureColumn('students', 'student_category', "TEXT DEFAULT 'NEW'");
  ensureColumn('students', 'education_system', "TEXT DEFAULT ''");
  ensureColumn('students', 'pathway_type', "TEXT DEFAULT ''");
  ensureColumn('students', 'trade_id', 'INTEGER REFERENCES technical_trades(id) ON DELETE SET NULL');
  ensureColumn('students', 'stream_id', 'INTEGER REFERENCES education_streams(id) ON DELETE SET NULL');
  ensureColumn('students', 'curriculum_version_id', 'INTEGER REFERENCES curriculum_versions(id) ON DELETE SET NULL');
  ensureColumn('students', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');

  ensureColumn('student_fee_snapshots', 'trade_id', 'INTEGER REFERENCES technical_trades(id) ON DELETE SET NULL');
  ensureColumn('student_fee_snapshots', 'stream_id', 'INTEGER REFERENCES education_streams(id) ON DELETE SET NULL');

  ensureColumn('academic_results', 'practical_score', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('academic_results', 'coefficient_snapshot', 'REAL NOT NULL DEFAULT 1.0');
  ensureColumn('academic_results', 'weighted_score', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('academic_results', 'curriculum_version_id', 'INTEGER REFERENCES curriculum_versions(id) ON DELETE SET NULL');
  ensureColumn('academic_results', 'subject_name_snapshot', "TEXT DEFAULT ''");
  ensureColumn('academic_results', 'ca_weight_pct', 'REAL NOT NULL DEFAULT 30.0');
  ensureColumn('academic_results', 'practical_weight_pct', 'REAL NOT NULL DEFAULT 0.0');
  ensureColumn('academic_results', 'exam_weight_pct', 'REAL NOT NULL DEFAULT 70.0');
  ensureColumn('academic_results', 'exam_format', "TEXT DEFAULT 'WRITTEN'");

  ensureColumn('official_receipts', 'signature_record_id', 'INTEGER');
  ensureColumn('official_receipts', 'approving_admin_id', 'INTEGER');
  ensureColumn('official_receipts', 'approving_admin_name', "TEXT DEFAULT ''");
  ensureColumn('official_receipts', 'approving_admin_designation', "TEXT DEFAULT ''");
  ensureColumn('official_receipts', 'document_sha256', "TEXT DEFAULT ''");
  ensureColumn('official_receipts', 'signature_config_version', 'INTEGER DEFAULT 1');

  // Migration 003: Operations, HR, Timetable, Events, Leave, Discipline, Messaging, Student Portal, and Configurable Campus Modules
  db.exec(`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      name_en TEXT NOT NULL,
      name_fr TEXT DEFAULT '',
      head_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, code)
    );

    CREATE TABLE IF NOT EXISTS staff_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      staff_code TEXT DEFAULT '',
      job_title TEXT DEFAULT '',
      employment_type TEXT NOT NULL DEFAULT 'FULL_TIME',
      employment_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (employment_status IN ('ACTIVE', 'ON_LEAVE', 'SUSPENDED', 'INACTIVE')),
      hire_date TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      attendance_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('PRESENT', 'ABSENT', 'LATE', 'ON_LEAVE')),
      note TEXT DEFAULT '',
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, user_id, attendance_date)
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      requester_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
      leave_type TEXT NOT NULL DEFAULT 'MEDICAL',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      review_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS timetable_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      teacher_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      room_label TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS school_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      title_en TEXT NOT NULL,
      title_fr TEXT DEFAULT '',
      event_type TEXT NOT NULL DEFAULT 'ACADEMIC',
      start_date TEXT NOT NULL,
      end_date TEXT DEFAULT '',
      location TEXT DEFAULT '',
      description TEXT DEFAULT '',
      is_public INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS disciplinary_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      incident_date TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'CONDUCT',
      severity TEXT NOT NULL DEFAULT 'LOW' CHECK (severity IN ('LOW', 'MODERATE', 'HIGH')),
      description TEXT NOT NULL,
      action_taken TEXT DEFAULT '',
      parent_notified INTEGER NOT NULL DEFAULT 0,
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS portal_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      sender_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS school_module_settings (
      school_id INTEGER PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
      library_enabled INTEGER NOT NULL DEFAULT 1,
      resources_enabled INTEGER NOT NULL DEFAULT 1,
      transport_enabled INTEGER NOT NULL DEFAULT 1,
      boarding_enabled INTEGER NOT NULL DEFAULT 1,
      messaging_enabled INTEGER NOT NULL DEFAULT 1,
      timetable_enabled INTEGER NOT NULL DEFAULT 1,
      hr_attendance_enabled INTEGER NOT NULL DEFAULT 1,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS library_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      author TEXT DEFAULT '',
      isbn TEXT DEFAULT '',
      category TEXT DEFAULT 'General',
      copies_total INTEGER NOT NULL DEFAULT 1 CHECK (copies_total >= 0),
      copies_available INTEGER NOT NULL DEFAULT 1 CHECK (copies_available >= 0),
      shelf_code TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS library_loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      book_id INTEGER NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
      student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
      borrower_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      borrowed_at TEXT NOT NULL DEFAULT (datetime('now')),
      due_date TEXT NOT NULL,
      returned_at TEXT,
      status TEXT NOT NULL DEFAULT 'BORROWED' CHECK (status IN ('BORROWED', 'RETURNED', 'OVERDUE')),
      issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS school_resources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      resource_type TEXT NOT NULL DEFAULT 'STUDY_GUIDE',
      url_or_ref TEXT NOT NULL,
      description TEXT DEFAULT '',
      is_public INTEGER NOT NULL DEFAULT 0,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transport_routes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      route_name TEXT NOT NULL,
      driver_name TEXT DEFAULT '',
      driver_phone TEXT DEFAULT '',
      vehicle_plate TEXT DEFAULT '',
      annual_fee REAL NOT NULL DEFAULT 0 CHECK (annual_fee >= 0),
      stops_summary TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transport_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      route_id INTEGER NOT NULL REFERENCES transport_routes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      pickup_stop TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS boarding_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      dormitory_name TEXT NOT NULL,
      room_number TEXT NOT NULL,
      bed_number TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'VACATED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(school_id, student_id)
    );

    CREATE INDEX IF NOT EXISTS idx_students_user ON students(school_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_timetable_class ON timetable_slots(school_id, class_id, day_of_week);
    CREATE INDEX IF NOT EXISTS idx_events_school ON school_events(school_id, start_date);
    CREATE INDEX IF NOT EXISTS idx_messages_participants ON portal_messages(school_id, sender_user_id, recipient_user_id);
    CREATE INDEX IF NOT EXISTS idx_leave_school ON leave_requests(school_id, status);
    CREATE INDEX IF NOT EXISTS idx_disciplinary_student ON disciplinary_records(school_id, student_id);

    -- Migration 004: SaaS Multi-Tenant Subscriptions, Platform Config & Controlled Onboarding
    CREATE TABLE IF NOT EXISTS saas_subscription_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_fr TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      description_fr TEXT NOT NULL DEFAULT '',
      billing_period TEXT NOT NULL DEFAULT 'ANNUAL' CHECK (billing_period IN ('MONTHLY', 'TERMLY', 'ANNUAL', 'CUSTOM')),
      duration_days INTEGER NOT NULL DEFAULT 365 CHECK (duration_days > 0),
      price REAL NOT NULL DEFAULT 0 CHECK (price >= 0),
      currency TEXT NOT NULL DEFAULT 'XAF',
      max_students INTEGER NOT NULL DEFAULT 500 CHECK (max_students > 0),
      max_staff INTEGER NOT NULL DEFAULT 50 CHECK (max_staff > 0),
      storage_limit_mb INTEGER NOT NULL DEFAULT 2048 CHECK (storage_limit_mb > 0),
      allowed_modules_json TEXT NOT NULL DEFAULT '{"library":true,"resources":true,"transport":true,"boarding":true,"messaging":true,"timetable":true,"hr_attendance":true}',
      features_json TEXT NOT NULL DEFAULT '[]',
      trial_enabled INTEGER NOT NULL DEFAULT 0,
      trial_days INTEGER NOT NULL DEFAULT 0,
      grace_period_days INTEGER NOT NULL DEFAULT 7,
      expired_mode TEXT NOT NULL DEFAULT 'READ_ONLY' CHECK (expired_mode IN ('READ_ONLY', 'SUSPENDED')),
      allow_upgrade INTEGER NOT NULL DEFAULT 1,
      allow_downgrade INTEGER NOT NULL DEFAULT 1,
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_platform_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      -- A. SaaS Settings
      platform_name TEXT NOT NULL DEFAULT 'KRR GLOBAL',
      platform_tagline_en TEXT NOT NULL DEFAULT 'Simplifying Education Administration. Connecting Schools, Parents and Students.',
      platform_tagline_fr TEXT NOT NULL DEFAULT 'Simplifier l’administration scolaire. Connecter écoles, parents et élèves.',
      company_legal_name TEXT NOT NULL DEFAULT 'KRR GLOBAL Education Systems',
      support_email TEXT NOT NULL DEFAULT 'support@krrglobal.com',
      support_phone TEXT NOT NULL DEFAULT '+237 600 000 000',
      company_address TEXT NOT NULL DEFAULT 'Douala, Cameroon',
      registration_enabled INTEGER NOT NULL DEFAULT 1,
      default_currency TEXT NOT NULL DEFAULT 'XAF',
      default_duration_days INTEGER NOT NULL DEFAULT 365,
      -- B. Subscription Settings
      auto_expire_enabled INTEGER NOT NULL DEFAULT 1,
      default_grace_days INTEGER NOT NULL DEFAULT 7,
      trial_policy_note TEXT NOT NULL DEFAULT 'Optional evaluation trials may be configured per subscription plan.',
      upgrade_policy_note TEXT NOT NULL DEFAULT 'Schools may upgrade or renew their active subscription by submitting verified Mobile Money proof.',
      -- C. Payment Settings
      mtn_momo_enabled INTEGER NOT NULL DEFAULT 1,
      mtn_momo_number TEXT NOT NULL DEFAULT '+237 670 000 100',
      mtn_momo_account_name TEXT NOT NULL DEFAULT 'KRR GLOBAL SaaS Subscriptions',
      mtn_momo_instructions TEXT NOT NULL DEFAULT 'Dial *126#, transfer the exact subscription amount to the official KRR GLOBAL MTN MoMo number, keep your transaction reference ID, and upload your confirmation screenshot.',
      orange_money_enabled INTEGER NOT NULL DEFAULT 1,
      orange_money_number TEXT NOT NULL DEFAULT '+237 690 000 200',
      orange_money_account_name TEXT NOT NULL DEFAULT 'KRR GLOBAL SaaS Subscriptions',
      orange_money_instructions TEXT NOT NULL DEFAULT 'Dial #150#, transfer the exact subscription amount to the official KRR GLOBAL Orange Money number, keep your transaction reference ID, and upload your confirmation screenshot.',
      accepted_currencies_json TEXT NOT NULL DEFAULT '["XAF"]',
      require_proof_upload INTEGER NOT NULL DEFAULT 1,
      require_transaction_ref INTEGER NOT NULL DEFAULT 1,
      payment_alert_email TEXT NOT NULL DEFAULT 'billing@krrglobal.com',
      -- D. School Registration Settings
      required_fields_json TEXT NOT NULL DEFAULT '["schoolName","schoolType","country","city","schoolPhone","adminFullName","adminEmail","adminPhone","password"]',
      required_docs_json TEXT NOT NULL DEFAULT '["PAYMENT_PROOF"]',
      require_admin_approval INTEGER NOT NULL DEFAULT 1,
      email_app_submitted_tpl TEXT NOT NULL DEFAULT 'We have received your school onboarding application ({applicationNumber}). Please complete Mobile Money payment and upload proof to proceed.',
      email_more_info_tpl TEXT NOT NULL DEFAULT 'Additional verification details are requested for application {applicationNumber}: {note}',
      email_rejected_tpl TEXT NOT NULL DEFAULT 'Your subscription payment verification for {applicationNumber} could not be confirmed: {note}',
      email_activated_tpl TEXT NOT NULL DEFAULT 'Congratulations! {schoolName} is now active on KRR GLOBAL. Sign in at {loginUrl} using your administrator email.',
      -- E. Public Website & SEO Settings
      hero_headline_en TEXT NOT NULL DEFAULT 'Complete School Management, Admissions & Verified Fee Administration Platform',
      hero_headline_fr TEXT NOT NULL DEFAULT 'Plateforme Complète de Gestion Scolaire, Admissions et Paiements Vérifiés',
      hero_subheadline_en TEXT NOT NULL DEFAULT 'Empower your institution with online child registration, Anglophone & Francophone academic management, transparent tuition tracking, MTN MoMo & Orange Money verification, and QR-secured official PDF receipts.',
      hero_subheadline_fr TEXT NOT NULL DEFAULT 'Dotez votre établissement d’inscriptions en ligne, d’une gestion académique anglophone et francophone, du suivi des frais de scolarité et de reçus PDF officiels vérifiés par QR.',
      overview_title_en TEXT NOT NULL DEFAULT 'Built for Modern African & International Schools',
      overview_title_fr TEXT NOT NULL DEFAULT 'Conçu pour les Écoles Modernes',
      overview_body_en TEXT NOT NULL DEFAULT 'KRR GLOBAL unifies school administration, parent engagement, bursary accountability, and student records in one secure multi-tenant cloud workspace.',
      overview_body_fr TEXT NOT NULL DEFAULT 'KRR GLOBAL unifie administration scolaire, portail parents, économat vérifié et dossiers élèves dans un espace sécurisé multi-établissements.',
      features_json TEXT NOT NULL DEFAULT '[]',
      benefits_json TEXT NOT NULL DEFAULT '[]',
      onboarding_steps_json TEXT NOT NULL DEFAULT '[]',
      payment_explanation_en TEXT NOT NULL DEFAULT 'School subscriptions are activated via verified local MTN Mobile Money and Orange Money transfers. Submit your payment reference and proof screenshot for manual verification by KRR GLOBAL billing administrators—no automatic charges or unverified self-activations.',
      payment_explanation_fr TEXT NOT NULL DEFAULT 'Les abonnements scolaires sont activés par transfert local vérifié MTN Mobile Money ou Orange Money. Soumettez la référence et la capture d’écran pour validation manuelle par l’administrateur KRR GLOBAL.',
      faqs_json TEXT NOT NULL DEFAULT '[]',
      visible_sections_json TEXT NOT NULL DEFAULT '{"overview":true,"features":true,"benefits":true,"pricing":true,"onboarding":true,"payment_guide":true,"faq":true,"contact":true,"verify":true,"schools_directory":false}',
      about_content_en TEXT NOT NULL DEFAULT 'KRR GLOBAL is an enterprise multi-tenant school management SaaS platform engineered to eliminate queues, manual receipt fraud, and fragmented academic tracking.',
      about_content_fr TEXT NOT NULL DEFAULT 'KRR GLOBAL est une plateforme SaaS de gestion scolaire multi-établissements conçue pour éliminer les files d’attente, la fraude documentaire et la gestion manuelle.',
      privacy_policy_en TEXT NOT NULL DEFAULT 'KRR GLOBAL processes school, parent, student, and payment verification records strictly for authorized educational administration. Payment proofs and school documents are stored in access-controlled private storage and never sold or publicly indexed.',
      privacy_policy_fr TEXT NOT NULL DEFAULT 'KRR GLOBAL traite les données scolaires et justificatifs de paiement uniquement pour l’administration éducative autorisée.',
      terms_content_en TEXT NOT NULL DEFAULT 'School subscriptions are provisioned per approved institution under the selected plan limits and billing duration. Accounts remain pending until payment verification is confirmed by a Platform Super Administrator.',
      terms_content_fr TEXT NOT NULL DEFAULT 'Les abonnements sont activés par établissement selon le forfait choisi après vérification effective du paiement par le Super Administrateur.',
      payment_policy_en TEXT NOT NULL DEFAULT 'All SaaS school subscription payments via MTN MoMo or Orange Money require valid transaction references and verifiable proof uploads. Rejected submissions include documented reasons so schools may resubmit corrected evidence.',
      payment_policy_fr TEXT NOT NULL DEFAULT 'Tout paiement d’abonnement via MTN MoMo ou Orange Money exige une référence de transaction valide et une preuve vérifiable.',
      cookie_notice_en TEXT NOT NULL DEFAULT 'Essential cookies and local storage are used strictly for session security, language selection, and theme preferences.',
      cookie_notice_fr TEXT NOT NULL DEFAULT 'Des cookies essentiels sont utilisés pour la sécurité de session, la langue et le thème.',
      cookie_consent_enabled INTEGER NOT NULL DEFAULT 1,
      seo_title TEXT NOT NULL DEFAULT 'KRR GLOBAL – School Management SaaS Platform & Mobile Money Billing',
      seo_meta_description TEXT NOT NULL DEFAULT 'All-in-one multi-tenant school management SaaS platform for admissions, report cards, tuition tracking, MTN MoMo & Orange Money verification, and official PDF receipts.',
      seo_keywords TEXT NOT NULL DEFAULT 'school management software, school fees payment, MTN MoMo school billing, Orange Money tuition, bilingual academic system, KRR GLOBAL',
      canonical_base_url TEXT NOT NULL DEFAULT '',
      og_title TEXT NOT NULL DEFAULT 'KRR GLOBAL – School Management SaaS Platform',
      og_description TEXT NOT NULL DEFAULT 'Manage admissions, bilingual academics, school fee installments, and official QR-verified receipts.',
      og_image_url TEXT NOT NULL DEFAULT '',
      robots_directive TEXT NOT NULL DEFAULT 'index, follow',
      sitemap_enabled INTEGER NOT NULL DEFAULT 1,
      adsense_publisher_id TEXT NOT NULL DEFAULT '',
      adsense_enabled INTEGER NOT NULL DEFAULT 0,
      footer_copyright TEXT NOT NULL DEFAULT 'KRR GLOBAL. All rights reserved.',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_school_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_number TEXT NOT NULL UNIQUE,
      plan_id INTEGER NOT NULL REFERENCES saas_subscription_plans(id),
      billing_period TEXT NOT NULL DEFAULT 'ANNUAL',
      school_name TEXT NOT NULL,
      school_type TEXT NOT NULL DEFAULT 'BILINGUAL_SECONDARY',
      registration_number TEXT DEFAULT '',
      country TEXT NOT NULL DEFAULT 'CM',
      city TEXT NOT NULL DEFAULT '',
      address TEXT DEFAULT '',
      school_phone TEXT NOT NULL DEFAULT '',
      school_email TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'XAF',
      admin_full_name TEXT NOT NULL,
      admin_email TEXT NOT NULL,
      admin_phone TEXT NOT NULL DEFAULT '',
      admin_password_hash TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      extra_fields_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT' CHECK (
        status IN (
          'DRAFT',
          'SUBMITTED',
          'PENDING_PAYMENT',
          'PAYMENT_UNDER_REVIEW',
          'ADDITIONAL_INFO_REQUIRED',
          'PAYMENT_REJECTED',
          'APPROVED',
          'ACTIVE',
          'SUSPENDED',
          'EXPIRED'
        )
      ),
      assigned_school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
      admin_notes TEXT DEFAULT '',
      info_request_message TEXT DEFAULT '',
      rejection_reason TEXT DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      activated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_application_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES saas_school_applications(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL DEFAULT 'AUTHORIZATION_LETTER',
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_payment_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      submission_ref TEXT NOT NULL UNIQUE,
      application_id INTEGER REFERENCES saas_school_applications(id) ON DELETE CASCADE,
      school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
      plan_id INTEGER NOT NULL REFERENCES saas_subscription_plans(id),
      purpose TEXT NOT NULL DEFAULT 'NEW_SCHOOL' CHECK (purpose IN ('NEW_SCHOOL', 'RENEWAL', 'UPGRADE', 'DOWNGRADE')),
      payment_method TEXT NOT NULL CHECK (payment_method IN ('MTN_MOMO', 'ORANGE_MONEY')),
      amount_submitted REAL NOT NULL CHECK (amount_submitted > 0),
      currency TEXT NOT NULL DEFAULT 'XAF',
      transaction_ref TEXT NOT NULL,
      payment_date TEXT NOT NULL DEFAULT '',
      sender_number TEXT NOT NULL DEFAULT '',
      notes TEXT DEFAULT '',
      proof_stored_filename TEXT NOT NULL DEFAULT '',
      proof_original_filename TEXT NOT NULL DEFAULT '',
      proof_mime_type TEXT NOT NULL DEFAULT '',
      proof_size_bytes INTEGER NOT NULL DEFAULT 0,
      proof_sha256 TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'ADDITIONAL_INFO_REQUIRED')),
      confirmed_amount REAL,
      reviewer_notes TEXT DEFAULT '',
      verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS saas_subscription_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      plan_id INTEGER REFERENCES saas_subscription_plans(id) ON DELETE SET NULL,
      previous_plan_id INTEGER REFERENCES saas_subscription_plans(id) ON DELETE SET NULL,
      action TEXT NOT NULL CHECK (action IN ('ACTIVATED', 'RENEWED', 'UPGRADED', 'DOWNGRADED', 'SUSPENDED', 'EXTENDED', 'EXPIRED', 'REACTIVATED')),
      starts_at TEXT,
      ends_at TEXT,
      notes TEXT DEFAULT '',
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_saas_apps_email_status ON saas_school_applications(admin_email, status);
    CREATE INDEX IF NOT EXISTS idx_saas_pay_status ON saas_payment_submissions(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_saas_sub_history_school ON saas_subscription_history(school_id, created_at);
  `);

  ensureColumn('school_subscriptions', 'plan_id', 'INTEGER');
  ensureColumn('school_subscriptions', 'grace_ends_at', 'TEXT');
  ensureColumn('school_subscriptions', 'max_staff', 'INTEGER NOT NULL DEFAULT 50');
  ensureColumn('school_subscriptions', 'storage_limit_mb', 'INTEGER NOT NULL DEFAULT 2048');
  ensureColumn('school_subscriptions', 'allowed_modules_json', "TEXT DEFAULT '{}'");
  ensureColumn('school_subscriptions', 'expired_mode', "TEXT NOT NULL DEFAULT 'READ_ONLY'");
  ensureColumn('school_subscriptions', 'updated_at', "TEXT DEFAULT ''");

  // Seed default SaaS subscription plans ONLY when catalog is empty (preserves any admin customizations)
  const planCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM saas_subscription_plans`).get() as { cnt: number }).cnt;
  if (planCount === 0) {
    const insertPlan = db.prepare(
      `INSERT INTO saas_subscription_plans (
        code, name_en, name_fr, description_en, description_fr, billing_period, duration_days,
        price, currency, max_students, max_staff, storage_limit_mb, allowed_modules_json,
        features_json, trial_enabled, trial_days, grace_period_days, expired_mode,
        allow_upgrade, allow_downgrade, is_featured, is_active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertPlan.run(
      'STARTER',
      'Starter Campus',
      'Forfait Démarrage',
      'Essential online admissions, fee invoices, Mobile Money proof verification, and official PDF receipts for growing schools.',
      'Inscriptions en ligne, facturation des frais, vérification Mobile Money et reçus PDF officiels.',
      'ANNUAL',
      365,
      120000,
      'XAF',
      350,
      35,
      1024,
      JSON.stringify({ library: false, resources: true, transport: false, boarding: false, messaging: true, timetable: true, hr_attendance: true }),
      JSON.stringify([
        'Up to 350 active students & 35 staff',
        'Online Admissions + Document Uploads',
        'MTN MoMo & Orange Money Verification',
        'Official A4 QR-Verified PDF Receipts',
        'Bilingual English & French Portals',
      ]),
      0,
      0,
      7,
      'READ_ONLY',
      1,
      0,
      0,
      1,
      1
    );
    insertPlan.run(
      'STANDARD_BILINGUAL',
      'Standard Bilingual',
      'Standard Bilingue',
      'Complete Anglophone & Francophone General + Technical education management, report card scanner, HR, and parent/student portals.',
      'Gestion complète bilingue général & technique, scanner de bulletins, RH et portails parents/élèves.',
      'ANNUAL',
      365,
      250000,
      'XAF',
      1200,
      120,
      5120,
      JSON.stringify({ library: true, resources: true, transport: true, boarding: true, messaging: true, timetable: true, hr_attendance: true }),
      JSON.stringify([
        'Up to 1,200 students & 120 staff',
        'Anglophone & Francophone General + Technical Trades',
        'Anti-Fraud Report Card Scanner & OCR',
        'Installments, Fee Adjustments & Automated Reminders',
        'Student Portal, Timetable, Attendance & Library',
      ]),
      1,
      14,
      10,
      'READ_ONLY',
      1,
      1,
      1,
      1,
      2
    );
    insertPlan.run(
      'ENTERPRISE',
      'Enterprise Multi-Campus',
      'Entreprise Multi-Campus',
      'High-capacity institutional plan with expanded student/staff quotas, full campus operations modules, and custom branding.',
      'Forfait institutionnel haute capacité avec tous les modules campus, image de marque personnalisée et support prioritaire.',
      'ANNUAL',
      365,
      480000,
      'XAF',
      5000,
      400,
      20480,
      JSON.stringify({ library: true, resources: true, transport: true, boarding: true, messaging: true, timetable: true, hr_attendance: true }),
      JSON.stringify([
        'Up to 5,000 students & 400 staff',
        '20 GB private document & receipt vault',
        'Transport, Boarding, HR & Campus Messaging',
        'Digital Admin Signatures & White-Label Microsite',
        'Dedicated Billing & Priority Support',
      ]),
      0,
      0,
      14,
      'READ_ONLY',
      0,
      1,
      0,
      1,
      3
    );
  }

  // Ensure singleton SaaS platform settings row exists and initialize default rich content once
  db.prepare(`INSERT OR IGNORE INTO saas_platform_settings (id) VALUES (1)`).run();
  const settingsRow = db.prepare(`SELECT features_json FROM saas_platform_settings WHERE id = 1`).get() as {
    features_json: string;
  };
  if (!settingsRow.features_json || settingsRow.features_json === '[]') {
    db.prepare(
      `UPDATE saas_platform_settings SET
        features_json = ?,
        benefits_json = ?,
        onboarding_steps_json = ?,
        faqs_json = ?
       WHERE id = 1`
    ).run(
      JSON.stringify([
        {
          title_en: 'Online Admissions & OCR Verification',
          title_fr: 'Admissions en ligne & vérification OCR',
          desc_en: 'Parents submit child applications, upload birth certificates and report cards, and track approval remotely.',
          desc_fr: 'Les parents déposent les dossiers, pièces justificatives et bulletins en ligne et suivent chaque décision.',
        },
        {
          title_en: 'Bilingual General & Technical Education',
          title_fr: 'Systèmes Anglophone & Francophone',
          desc_en: 'Full support for Year 1–7, Form 1–Upper Sixth, 6ème–Terminale, technical trades, streams, and grading.',
          desc_fr: 'Prise en charge complète de la 6ème à la Terminale, Year 1–7, Form 1–Upper Sixth, filières et spécialités techniques.',
        },
        {
          title_en: 'Verified Mobile Money Bursary',
          title_fr: 'Économat Mobile Money vérifié',
          desc_en: 'Flexible fee schedules, installment tracking, MTN MoMo & Orange Money proof uploads, and strict bursar confirmation.',
          desc_fr: 'Tranches de paiement, soumission de preuves MTN MoMo & Orange Money et validation stricte par l’économe.',
        },
        {
          title_en: 'QR-Verified Official PDF Receipts',
          title_fr: 'Reçus PDF officiels avec QR code',
          desc_en: 'Digitally signed A4 bilingual receipts generated on confirmation with instant public authenticity lookup.',
          desc_fr: 'Reçus A4 bilingues avec signature numérique et vérification publique instantanée par QR code.',
        },
        {
          title_en: 'Anti-Fraud Report Card Scanner',
          title_fr: 'Scanner anti-fraude de bulletins',
          desc_en: 'Verify issued report cards against cryptographic hashes, arithmetic totals, and school stamps.',
          desc_fr: 'Contrôle d’authenticité des bulletins par empreinte cryptographique, cohérence arithmétique et cachets.',
        },
        {
          title_en: 'Complete School Operations & Portals',
          title_fr: 'Portails Parents, Élèves & Personnel',
          desc_en: 'Role-isolated workspaces for Principals, Bursars, Teachers, Admissions Officers, Parents, and Students.',
          desc_fr: 'Espaces dédiés et sécurisés pour Direction, Économat, Enseignants, Parents et Élèves.',
        },
      ]),
      JSON.stringify([
        {
          role_en: 'School Administrators & Owners',
          role_fr: 'Promoteurs & Direction',
          points_en: ['Complete multi-campus tenant isolation', 'Configurable academic structures & fee schedules', 'Real-time financial ledger & immutable audit trails'],
          points_fr: ['Isolation stricte par établissement', 'Structures académiques et grilles tarifaires configurables', 'Journal financier temps réel et piste d’audit'],
        },
        {
          role_en: 'Bursars & Accountants',
          role_fr: 'Économes & Comptables',
          points_en: ['Zero unverified balance changes', 'Side-by-side MoMo/OM proof & reference check', 'Automated installment payment reminders'],
          points_fr: ['Aucune mise à jour de solde sans validation', 'Contrôle visuel des captures et références MoMo/OM', 'Rappels automatisés d’échéances'],
        },
        {
          role_en: 'Teachers & Staff',
          role_fr: 'Enseignants & Personnel',
          points_en: ['Structured mark entry (CA, practicals, exams)', 'Class attendance & timetable scheduling', 'Automatic ranking & report card issuance'],
          points_fr: ['Saisie structurée des notes (CC, TP, examens)', 'Appels quotidiens et emplois du temps', 'Calcul automatique des rangs et bulletins'],
        },
        {
          role_en: 'Parents & Students',
          role_fr: 'Parents & Élèves',
          points_en: ['Zero physical queues for admissions or fees', 'Instant PDF receipts and attendance alerts', 'Access timetables, grades & study resources'],
          points_fr: ['Fini les files d’attente pour inscriptions ou paiements', 'Reçus PDF officiels et suivi d’assiduité', 'Accès direct aux emplois du temps et notes'],
        },
      ]),
      JSON.stringify([
        { step: '01', title_en: 'Choose Subscription Plan', title_fr: 'Choisir un forfait', desc_en: 'Select Starter, Standard, or Enterprise based on your student capacity and campus modules.', desc_fr: 'Sélectionnez le forfait adapté à vos effectifs et modules.' },
        { step: '02', title_en: 'Submit School Application', title_fr: 'Déposer la demande', desc_en: 'Enter official school details and prospective School Administrator credentials.', desc_fr: 'Renseignez les informations officielles de l’école et du compte administrateur.' },
        { step: '03', title_en: 'Receive Payment Instructions', title_fr: 'Instructions de paiement', desc_en: 'View active KRR GLOBAL MTN MoMo or Orange Money receiving numbers and exact fee.', desc_fr: 'Consultez les numéros officiels MTN MoMo ou Orange Money de la plateforme.' },
        { step: '04', title_en: 'Upload Payment Proof', title_fr: 'Téléverser la preuve', desc_en: 'Submit transaction reference ID, payment date, sender number, and screenshot/PDF proof.', desc_fr: 'Joignez la référence de transaction et la capture ou PDF justificatif.' },
        { step: '05', title_en: 'Super Admin Verification', title_fr: 'Vérification Super Admin', desc_en: 'KRR GLOBAL billing administrators review your proof manually—never auto-approved.', desc_fr: 'Nos administrateurs vérifient manuellement votre preuve avant toute activation.' },
        { step: '06', title_en: 'Tenant Provisioning', title_fr: 'Activation de l’espace', desc_en: 'Upon confirmation, your isolated school workspace, subscription limits, and admin login activate atomically.', desc_fr: 'Dès validation, votre établissement, vos quotas et votre accès administrateur sont activés.' },
        { step: '07', title_en: 'Sign In & Launch', title_fr: 'Connexion & lancement', desc_en: 'Log in immediately to configure classes, fee schedules, staff, and invite parents.', desc_fr: 'Connectez-vous pour configurer vos classes, frais, équipes et accueillir vos parents.' },
      ]),
      JSON.stringify([
        {
          q_en: 'How long does school activation take after Mobile Money payment?',
          q_fr: 'Combien de temps prend l’activation après le paiement Mobile Money ?',
          a_en: 'Once you upload your MTN MoMo or Orange Money transaction reference and screenshot, our billing administrator verifies the transfer and activates your school tenant promptly.',
          a_fr: 'Dès le dépôt de votre référence et capture MTN MoMo ou Orange Money, l’administrateur vérifie le transfert et active votre espace école sans délai.',
        },
        {
          q_en: 'Can parents pay school fees in installments?',
          q_fr: 'Les parents peuvent-ils régler les frais de scolarité par tranches ?',
          a_en: 'Yes. Each school configures installment schedules, deadlines, minimum initial payments, and automated reminders per academic year or class.',
          a_fr: 'Oui. Chaque établissement paramètre ses tranches, échéances, montants minimums et rappels automatiques.',
        },
        {
          q_en: 'Is student and financial data separated between schools?',
          q_fr: 'Les données sont-elles strictement isolées entre les écoles ?',
          a_en: 'Strictly. Every database query, uploaded file, receipt, and user session is scoped to the authenticated school tenant with full audit logging.',
          a_fr: 'Absolument. Chaque requête, document, reçu et session est cloisonné par établissement avec journal d’audit complet.',
        },
        {
          q_en: 'How can anyone verify if a receipt or report card is genuine?',
          q_fr: 'Comment vérifier l’authenticité d’un reçu ou d’un bulletin ?',
          a_en: 'Every confirmed receipt and issued report card carries a unique verification code and QR code that can be checked publicly on the Verify page.',
          a_fr: 'Chaque reçu confirmé et bulletin officiel dispose d’un code unique et d’un QR code vérifiables sur la page publique de vérification.',
        },
      ])
    );
  }

  // Non-destructive migration version ledger (never truncates or resets existing tables)
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  const recordMigration = db.prepare(
    `INSERT OR IGNORE INTO schema_migrations (version, description) VALUES (?, ?)`
  );
  recordMigration.run(
    '001_core_multi_tenant_schema',
    'Core schools, users, admissions, invoices, installments, Mobile Money verification, receipts, and reminders'
  );
  recordMigration.run(
    '002_expanded_academics_fees_branding_scanner',
    'Bilingual Anglophone/Francophone pathways, trades, streams, curriculum, fee snapshots, signatures, branding, public CMS, and anti-fraud report card scanner'
  );
  recordMigration.run(
    '003_operations_hr_portal_modules',
    'Password reset tokens, HR departments/staff/attendance, leave requests, timetable, events, discipline, messaging, student portal user linkage, and configurable campus modules'
  );
  recordMigration.run(
    '004_saas_subscriptions_onboarding',
    'SaaS subscription plan catalog, singleton platform/SEO/payment configuration, 7-step school onboarding applications, manual Mobile Money proof verification, subscription history, and tenant limit enforcement'
  );

  // Migration 005: Teacher Management, Assessment Components, Submission Workflow & Digital Report Cards
  ensureColumn('teacher_assignments', 'term', "TEXT NOT NULL DEFAULT 'ALL'");
  ensureColumn('teacher_assignments', 'marks_deadline', "TEXT DEFAULT ''");
  ensureColumn('teacher_assignments', 'notes', "TEXT DEFAULT ''");

  ensureColumn('staff_profiles', 'qualifications', "TEXT DEFAULT ''");
  ensureColumn('staff_profiles', 'specialization', "TEXT DEFAULT ''");

  ensureColumn('academic_results', 'assessment_type', "TEXT NOT NULL DEFAULT 'TERM_COMPOSITE'");
  ensureColumn('academic_results', 'class_test_score', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('academic_results', 'assignment_score', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('academic_results', 'max_score', 'REAL NOT NULL DEFAULT 20.0');
  ensureColumn('academic_results', 'percentage', 'REAL NOT NULL DEFAULT 0.0');
  ensureColumn('academic_results', 'assessment_date', "TEXT DEFAULT ''");
  ensureColumn('academic_results', 'submission_status', "TEXT NOT NULL DEFAULT 'DRAFT'");
  ensureColumn('academic_results', 'submitted_at', 'TEXT');
  ensureColumn('academic_results', 'reviewed_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  ensureColumn('academic_results', 'reviewed_at', 'TEXT');
  ensureColumn('academic_results', 'review_note', "TEXT DEFAULT ''");
  ensureColumn('academic_results', 'updated_at', "TEXT DEFAULT ''");

  db.exec(`
    CREATE TABLE IF NOT EXISTS student_assessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      teacher_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      term TEXT NOT NULL,
      assessment_type TEXT NOT NULL CHECK (assessment_type IN (
        'CONTINUOUS_ASSESSMENT',
        'CLASS_TEST',
        'ASSIGNMENT',
        'PRACTICAL',
        'EXAM',
        'TERM_COMPOSITE'
      )),
      title TEXT NOT NULL DEFAULT '',
      assessment_date TEXT NOT NULL DEFAULT '',
      obtained_score REAL NOT NULL DEFAULT 0,
      max_score REAL NOT NULL DEFAULT 20,
      percentage REAL NOT NULL DEFAULT 0,
      grade_letter TEXT NOT NULL DEFAULT '',
      teacher_comment TEXT DEFAULT '',
      submission_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (submission_status IN (
        'DRAFT',
        'SUBMITTED',
        'APPROVED',
        'RETURNED_FOR_CORRECTION',
        'PUBLISHED'
      )),
      submitted_at TEXT,
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      review_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS marks_submission_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
      teacher_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      term TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL CHECK (action IN (
        'SAVED_DRAFT',
        'SUBMITTED',
        'APPROVED',
        'RETURNED_FOR_CORRECTION',
        'PUBLISHED'
      )),
      entries_count INTEGER NOT NULL DEFAULT 0,
      status_snapshot TEXT NOT NULL DEFAULT 'DRAFT',
      note TEXT DEFAULT '',
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_stu_assess_scope ON student_assessments(school_id, teacher_user_id, class_id, subject_id, term);
    CREATE INDEX IF NOT EXISTS idx_marks_logs_school ON marks_submission_logs(school_id, teacher_user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_acad_res_status ON academic_results(school_id, class_id, subject_id, term, submission_status);
  `);

  recordMigration.run(
    '005_teacher_management_assessments',
    'Teacher provisioning extensions, multi-component student assessments, marks draft/submission/review workflow, and digital report card metadata'
  );

  // Migration 006: Commercial Developer API Marketplace, Scoped API Keys, Orders & Usage Telemetry
  db.exec(`
    CREATE TABLE IF NOT EXISTS developer_api_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_fr TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      description_fr TEXT NOT NULL DEFAULT '',
      billing_period TEXT NOT NULL DEFAULT 'MONTHLY' CHECK (billing_period IN ('MONTHLY', 'ANNUAL', 'LIFETIME')),
      duration_days INTEGER NOT NULL DEFAULT 30,
      price REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XAF',
      monthly_request_quota INTEGER NOT NULL DEFAULT 25000,
      rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
      max_api_keys INTEGER NOT NULL DEFAULT 2,
      allowed_scopes_json TEXT NOT NULL DEFAULT '["usage:read","schools:read","academics:read","verify:read"]',
      features_json TEXT NOT NULL DEFAULT '[]',
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS developer_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      company_name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      website_url TEXT NOT NULL DEFAULT '',
      intended_use_case TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS developer_sessions (
      token_hash TEXT PRIMARY KEY,
      developer_id INTEGER NOT NULL REFERENCES developer_accounts(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      ip_address TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS developer_api_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      developer_id INTEGER NOT NULL REFERENCES developer_accounts(id) ON DELETE CASCADE,
      plan_id INTEGER NOT NULL REFERENCES developer_api_plans(id) ON DELETE RESTRICT,
      school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
      billing_period TEXT NOT NULL DEFAULT 'MONTHLY',
      amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'XAF',
      payment_method TEXT NOT NULL DEFAULT 'MTN_MOMO' CHECK (payment_method IN ('MTN_MOMO', 'ORANGE_MONEY', 'ADMIN_GRANT')),
      transaction_ref TEXT NOT NULL DEFAULT '',
      sender_number TEXT NOT NULL DEFAULT '',
      payment_date TEXT NOT NULL DEFAULT '',
      proof_stored_filename TEXT NOT NULL DEFAULT '',
      proof_original_filename TEXT NOT NULL DEFAULT '',
      proof_mime_type TEXT NOT NULL DEFAULT '',
      proof_size_bytes INTEGER NOT NULL DEFAULT 0,
      proof_sha256 TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT' CHECK (status IN (
        'PENDING_PAYMENT',
        'PAYMENT_UNDER_REVIEW',
        'APPROVED',
        'REJECTED'
      )),
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      review_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS developer_api_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      developer_id INTEGER NOT NULL REFERENCES developer_accounts(id) ON DELETE CASCADE,
      plan_id INTEGER NOT NULL REFERENCES developer_api_plans(id) ON DELETE RESTRICT,
      order_id INTEGER REFERENCES developer_api_orders(id) ON DELETE SET NULL,
      school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'SUSPENDED')),
      starts_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      monthly_request_quota INTEGER NOT NULL DEFAULT 25000,
      rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
      max_api_keys INTEGER NOT NULL DEFAULT 2,
      allowed_scopes_json TEXT NOT NULL DEFAULT '["usage:read","schools:read","academics:read","verify:read"]',
      requests_used_month INTEGER NOT NULL DEFAULT 0,
      quota_reset_at TEXT NOT NULL DEFAULT (datetime('now', '+30 days')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS developer_api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      developer_id INTEGER NOT NULL REFERENCES developer_accounts(id) ON DELETE CASCADE,
      subscription_id INTEGER NOT NULL REFERENCES developer_api_subscriptions(id) ON DELETE CASCADE,
      school_id INTEGER REFERENCES schools(id) ON DELETE SET NULL,
      key_name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      scopes_json TEXT NOT NULL DEFAULT '["usage:read","schools:read","academics:read","verify:read"]',
      allowed_ips TEXT NOT NULL DEFAULT '',
      webhook_url TEXT NOT NULL DEFAULT '',
      webhook_secret_hash TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
      last_used_at TEXT,
      total_requests INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS developer_api_usage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      api_key_id INTEGER NOT NULL REFERENCES developer_api_keys(id) ON DELETE CASCADE,
      developer_id INTEGER NOT NULL REFERENCES developer_accounts(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL,
      method TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_dev_orders_status ON developer_api_orders(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_dev_subs_dev ON developer_api_subscriptions(developer_id, status);
    CREATE INDEX IF NOT EXISTS idx_dev_keys_hash ON developer_api_keys(key_hash, status);
    CREATE INDEX IF NOT EXISTS idx_dev_usage_dev ON developer_api_usage_logs(developer_id, created_at DESC);
  `);

  const devPlansCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM developer_api_plans`).get() as { cnt: number }).cnt;
  if (devPlansCount === 0) {
    const insDevPlan = db.prepare(
      `INSERT INTO developer_api_plans (
        code, name_en, name_fr, description_en, description_fr, billing_period, duration_days,
        price, currency, monthly_request_quota, rate_limit_per_minute, max_api_keys,
        allowed_scopes_json, features_json, is_featured, is_active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );

    insDevPlan.run(
      'DEV_STARTER',
      'Starter Integrator API',
      'API Intégrateur Débutant',
      'Ideal for school websites, WordPress portals, and anti-fraud document verification widgets.',
      'Idéal pour les sites scolaires, portails WordPress et vérificateurs de reçus et bulletins.',
      'MONTHLY',
      30,
      15000,
      'XAF',
      25000,
      60,
      2,
      JSON.stringify(['usage:read', 'schools:read', 'academics:read', 'verify:read']),
      JSON.stringify([
        '25,000 API requests / month',
        '60 requests / minute rate limit',
        'Up to 2 scoped live API keys',
        'Public school catalog, classes/trades & QR receipt/report card verification',
      ]),
      0,
      1
    );

    insDevPlan.run(
      'DEV_PRO',
      'Growth EdTech API',
      'API EdTech Croissance',
      'Built for third-party mobile apps, admissions portals, and tuition reconciliation dashboards.',
      'Conçu pour les applications mobiles tierces, portails d’admission et intégrations comptables.',
      'MONTHLY',
      30,
      45000,
      'XAF',
      250000,
      300,
      5,
      JSON.stringify(['usage:read', 'schools:read', 'academics:read', 'fees:read', 'verify:read', 'admissions:write']),
      JSON.stringify([
        '250,000 API requests / month',
        '300 requests / minute rate limit',
        'Up to 5 scoped live API keys + IP allowlisting',
        'Programmatic online admissions submission & published fee schedule sync',
      ]),
      1,
      2
    );

    insDevPlan.run(
      'DEV_ENTERPRISE',
      'Enterprise Partner Suite',
      'Suite Partenaire Entreprise',
      'Full annual commercial license for national school networks, fintechs, and SaaS integrators.',
      'Licence commerciale annuelle complète pour réseaux scolaires, fintechs et éditeurs SaaS.',
      'ANNUAL',
      365,
      350000,
      'XAF',
      2000000,
      1200,
      20,
      JSON.stringify(['usage:read', 'schools:read', 'academics:read', 'fees:read', 'verify:read', 'admissions:write']),
      JSON.stringify([
        '2,000,000 API requests / month',
        '1,200 requests / minute burst limit',
        'Up to 20 API keys + OpenAPI 3.1 schema access',
        'Multi-school tenant access & priority engineering support',
      ]),
      0,
      3
    );
  }

  recordMigration.run(
    '006_commercial_developer_api',
    'Commercial developer API plans, developer accounts, purchase orders, scoped API keys, and request usage telemetry'
  );
}

export function logAudit(params: {
  schoolId: number | null;
  actorUserId: number | null;
  entityType: string;
  entityId: string | number;
  action: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}): void {
  db.prepare(
    `INSERT INTO payment_audit_logs (school_id, actor_user_id, entity_type, entity_id, action, details_json, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.schoolId,
    params.actorUserId,
    params.entityType,
    String(params.entityId),
    params.action,
    JSON.stringify(params.details ?? {}),
    params.ipAddress ?? ''
  );
}
