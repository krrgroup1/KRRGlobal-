-- KRR GLOBAL PostgreSQL 15+ Normalized Multi-Tenant Schema
CREATE TABLE IF NOT EXISTS schools (
  id BIGSERIAL PRIMARY KEY,
  slug VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  slogan VARCHAR(255) DEFAULT '',
  country VARCHAR(10) NOT NULL DEFAULT 'CM',
  currency VARCHAR(10) NOT NULL DEFAULT 'XAF',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Africa/Douala',
  registration_number VARCHAR(120) DEFAULT '',
  tax_id VARCHAR(120) DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT REFERENCES schools(id) ON DELETE CASCADE,
  full_name VARCHAR(180) NOT NULL,
  email VARCHAR(180) NOT NULL UNIQUE,
  phone VARCHAR(64) DEFAULT '',
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(40) NOT NULL,
  language VARCHAR(4) NOT NULL DEFAULT 'en',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS school_payment_accounts (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  method VARCHAR(32) NOT NULL CHECK (method IN ('MTN_MOMO', 'ORANGE_MONEY')),
  account_holder_name VARCHAR(180) NOT NULL,
  phone_number VARCHAR(64) NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, method)
);

CREATE TABLE IF NOT EXISTS payment_submissions (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL,
  invoice_id BIGINT NOT NULL,
  installment_schedule_id BIGINT,
  parent_id BIGINT NOT NULL,
  submission_ref VARCHAR(80) NOT NULL UNIQUE,
  payment_method VARCHAR(32) NOT NULL CHECK (payment_method IN ('MTN_MOMO', 'ORANGE_MONEY')),
  amount_submitted NUMERIC(14,2) NOT NULL CHECK (amount_submitted > 0),
  sender_number VARCHAR(64) NOT NULL,
  receiving_account_number VARCHAR(64) NOT NULL,
  transaction_ref VARCHAR(120) NOT NULL,
  transaction_date DATE NOT NULL,
  status VARCHAR(64) NOT NULL DEFAULT 'PENDING_ADMINISTRATOR_VERIFICATION',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  submission_id BIGINT NOT NULL UNIQUE REFERENCES payment_submissions(id) ON DELETE RESTRICT,
  student_id BIGINT NOT NULL,
  transaction_ref VARCHAR(120) NOT NULL,
  payment_method VARCHAR(32) NOT NULL,
  amount_confirmed NUMERIC(14,2) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'XAF',
  confirmed_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status VARCHAR(24) NOT NULL DEFAULT 'CONFIRMED',
  UNIQUE (school_id, payment_method, transaction_ref)
);

CREATE TABLE IF NOT EXISTS official_receipts (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  transaction_id BIGINT NOT NULL UNIQUE REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  student_id BIGINT NOT NULL,
  receipt_number VARCHAR(80) NOT NULL UNIQUE,
  verification_code VARCHAR(80) NOT NULL UNIQUE,
  qr_payload VARCHAR(255) NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  currency VARCHAR(10) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'ISSUED',
  pdf_stored_filename VARCHAR(255) NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
