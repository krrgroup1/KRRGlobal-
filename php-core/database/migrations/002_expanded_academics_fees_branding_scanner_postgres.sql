-- KRR GLOBAL Non-Destructive Migration 002 (PostgreSQL 15+)
-- Preserves all existing tables and rows; uses IF NOT EXISTS and ON CONFLICT DO NOTHING.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(80) PRIMARY KEY,
  description VARCHAR(255) NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS education_systems (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  code VARCHAR(24) NOT NULL CHECK (code IN ('ANGLOPHONE', 'FRANCOPHONE')),
  name_en VARCHAR(160) NOT NULL,
  name_fr VARCHAR(160) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, code)
);

CREATE TABLE IF NOT EXISTS education_pathways (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  system_code VARCHAR(24) NOT NULL CHECK (system_code IN ('ANGLOPHONE', 'FRANCOPHONE')),
  pathway_type VARCHAR(24) NOT NULL CHECK (pathway_type IN ('GENERAL', 'TECHNICAL')),
  code VARCHAR(80) NOT NULL,
  name_en VARCHAR(180) NOT NULL,
  name_fr VARCHAR(180) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, code)
);

CREATE TABLE IF NOT EXISTS technical_trades (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  system_code VARCHAR(24) NOT NULL CHECK (system_code IN ('ANGLOPHONE', 'FRANCOPHONE')),
  code VARCHAR(64) NOT NULL,
  name_en VARCHAR(180) NOT NULL,
  name_fr VARCHAR(180) NOT NULL,
  description_en TEXT DEFAULT '',
  description_fr TEXT DEFAULT '',
  practical_focus TEXT DEFAULT '',
  exam_board VARCHAR(120) DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, system_code, code)
);

CREATE TABLE IF NOT EXISTS education_streams (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  system_code VARCHAR(24) NOT NULL CHECK (system_code IN ('ANGLOPHONE', 'FRANCOPHONE')),
  pathway_type VARCHAR(24) NOT NULL DEFAULT 'GENERAL' CHECK (pathway_type IN ('GENERAL', 'TECHNICAL')),
  stream_category VARCHAR(24) NOT NULL DEFAULT 'STREAM' CHECK (stream_category IN ('STREAM', 'SERIES')),
  code VARCHAR(64) NOT NULL,
  name_en VARCHAR(180) NOT NULL,
  name_fr VARCHAR(180) NOT NULL,
  description_en TEXT DEFAULT '',
  description_fr TEXT DEFAULT '',
  min_electives INT NOT NULL DEFAULT 0,
  max_electives INT NOT NULL DEFAULT 4,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, system_code, code)
);

CREATE TABLE IF NOT EXISTS report_card_records (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL,
  academic_year_id BIGINT NOT NULL,
  class_id BIGINT,
  term VARCHAR(64) NOT NULL,
  verification_code VARCHAR(80) NOT NULL UNIQUE,
  qr_payload VARCHAR(255) NOT NULL,
  snapshot_json TEXT NOT NULL,
  snapshot_hash VARCHAR(64) NOT NULL,
  document_sha256 VARCHAR(64) DEFAULT '',
  weighted_average NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  total_coefficient NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  subject_count INT NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'VALID' CHECK (status IN ('VALID', 'REVOKED')),
  revoked_reason TEXT DEFAULT '',
  issued_by BIGINT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, student_id, academic_year_id, term)
);

CREATE TABLE IF NOT EXISTS report_card_scanner_configs (
  school_id BIGINT PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
  scanner_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  allow_public_qr_verification BOOLEAN NOT NULL DEFAULT TRUE,
  require_verification_code_for_internal BOOLEAN NOT NULL DEFAULT TRUE,
  check_arithmetic_consistency BOOLEAN NOT NULL DEFAULT TRUE,
  detect_visual_tampering BOOLEAN NOT NULL DEFAULT TRUE,
  require_stamp_and_signature BOOLEAN NOT NULL DEFAULT TRUE,
  detect_duplicate_file_hash BOOLEAN NOT NULL DEFAULT TRUE,
  strict_student_name_match BOOLEAN NOT NULL DEFAULT TRUE,
  max_subject_score NUMERIC(6,2) NOT NULL DEFAULT 20.00,
  min_passing_average NUMERIC(6,2) NOT NULL DEFAULT 10.00,
  average_tolerance NUMERIC(6,2) NOT NULL DEFAULT 0.35,
  auto_authentic_threshold INT NOT NULL DEFAULT 80,
  fraud_flag_threshold INT NOT NULL DEFAULT 50,
  issuer_declaration TEXT DEFAULT '',
  updated_by BIGINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS report_card_scans (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  scanned_by_user_id BIGINT,
  admission_id BIGINT,
  student_id BIGINT,
  matched_record_id BIGINT REFERENCES report_card_records(id) ON DELETE SET NULL,
  scan_source VARCHAR(24) NOT NULL DEFAULT 'UPLOAD' CHECK (scan_source IN ('UPLOAD', 'CAMERA', 'QR_CODE', 'ADMISSION_DOC')),
  original_filename VARCHAR(255) DEFAULT '',
  stored_filename VARCHAR(255) DEFAULT '',
  file_sha256 VARCHAR(64) DEFAULT '',
  entered_verification_code VARCHAR(80) DEFAULT '',
  extracted_verification_code VARCHAR(80) DEFAULT '',
  extracted_student_name VARCHAR(180) DEFAULT '',
  extracted_school_name VARCHAR(200) DEFAULT '',
  claimed_average NUMERIC(6,2),
  recomputed_average NUMERIC(6,2),
  extracted_subjects_json TEXT DEFAULT '[]',
  checks_json TEXT DEFAULT '[]',
  fraud_flags_json TEXT DEFAULT '[]',
  trust_score INT NOT NULL DEFAULT 0,
  verdict VARCHAR(32) NOT NULL CHECK (verdict IN ('AUTHENTIC', 'SUSPICIOUS_REVIEW', 'FRAUD_DETECTED', 'UNVERIFIED_EXTERNAL')),
  review_status VARCHAR(32) NOT NULL DEFAULT 'PENDING' CHECK (review_status IN ('PENDING', 'CONFIRMED_LEGITIMATE', 'CONFIRMED_FRAUD')),
  review_notes TEXT DEFAULT '',
  reviewed_by BIGINT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schema_migrations (version, description)
VALUES ('002_expanded_academics_fees_branding_scanner', 'Expanded pathways, trades, streams, branding, signatures, CMS pages, and report card anti-fraud scanner')
ON CONFLICT (version) DO NOTHING;
