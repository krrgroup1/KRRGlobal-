-- KRR GLOBAL Non-Destructive Migration 002 (MySQL 8+ / MariaDB 10.6+)
-- Adds expanded academic pathways, trades, streams, curriculum, branding, signatures,
-- public website CMS, and report card anti-fraud scanner tables without modifying existing data.

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(80) PRIMARY KEY,
  description VARCHAR(255) NOT NULL,
  applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS education_systems (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  code ENUM('ANGLOPHONE','FRANCOPHONE') NOT NULL,
  name_en VARCHAR(160) NOT NULL,
  name_fr VARCHAR(160) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_edu_sys (school_id, code),
  CONSTRAINT fk_esys_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS education_pathways (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  system_code ENUM('ANGLOPHONE','FRANCOPHONE') NOT NULL,
  pathway_type ENUM('GENERAL','TECHNICAL') NOT NULL,
  code VARCHAR(80) NOT NULL,
  name_en VARCHAR(180) NOT NULL,
  name_fr VARCHAR(180) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_edu_pathway (school_id, code),
  CONSTRAINT fk_epw_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS technical_trades (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  system_code ENUM('ANGLOPHONE','FRANCOPHONE') NOT NULL,
  code VARCHAR(64) NOT NULL,
  name_en VARCHAR(180) NOT NULL,
  name_fr VARCHAR(180) NOT NULL,
  description_en TEXT,
  description_fr TEXT,
  practical_focus TEXT,
  exam_board VARCHAR(120) DEFAULT '',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_trade (school_id, system_code, code),
  CONSTRAINT fk_trade_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS education_streams (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  system_code ENUM('ANGLOPHONE','FRANCOPHONE') NOT NULL,
  pathway_type ENUM('GENERAL','TECHNICAL') NOT NULL DEFAULT 'GENERAL',
  stream_category ENUM('STREAM','SERIES') NOT NULL DEFAULT 'STREAM',
  code VARCHAR(64) NOT NULL,
  name_en VARCHAR(180) NOT NULL,
  name_fr VARCHAR(180) NOT NULL,
  description_en TEXT,
  description_fr TEXT,
  min_electives INT NOT NULL DEFAULT 0,
  max_electives INT NOT NULL DEFAULT 4,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_stream (school_id, system_code, code),
  CONSTRAINT fk_stream_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS school_branding_assets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  asset_type VARCHAR(32) NOT NULL,
  stored_filename VARCHAR(255) NOT NULL UNIQUE,
  original_filename VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  sha256 VARCHAR(64) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  uploaded_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sba_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS administrator_signatures (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  admin_user_id BIGINT UNSIGNED NOT NULL,
  admin_full_name VARCHAR(180) NOT NULL,
  official_designation VARCHAR(160) NOT NULL,
  signature_mode ENUM('UPLOAD','DRAWN') NOT NULL,
  stored_filename VARCHAR(255) NOT NULL UNIQUE,
  mime_type VARCHAR(100) NOT NULL,
  sha256 VARCHAR(64) NOT NULL,
  stamp_asset_id BIGINT UNSIGNED NULL,
  version INT NOT NULL DEFAULT 1,
  signature_date DATE NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deactivated_at DATETIME NULL,
  CONSTRAINT fk_asig_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS school_public_pages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  slug VARCHAR(80) NOT NULL,
  page_type VARCHAR(32) NOT NULL DEFAULT 'CUSTOM',
  title_en VARCHAR(200) NOT NULL,
  title_fr VARCHAR(200) DEFAULT '',
  summary_en TEXT,
  summary_fr TEXT,
  body_en LONGTEXT,
  body_fr LONGTEXT,
  seo_title VARCHAR(200) DEFAULT '',
  seo_description TEXT,
  status ENUM('DRAFT','PUBLISHED','SCHEDULED','ARCHIVED') NOT NULL DEFAULT 'PUBLISHED',
  scheduled_at DATETIME NULL,
  show_in_nav TINYINT(1) NOT NULL DEFAULT 1,
  show_in_footer TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 10,
  updated_by BIGINT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_page_slug (school_id, slug),
  CONSTRAINT fk_spp_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS report_card_records (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  academic_year_id BIGINT UNSIGNED NOT NULL,
  class_id BIGINT UNSIGNED NULL,
  term VARCHAR(64) NOT NULL,
  verification_code VARCHAR(80) NOT NULL UNIQUE,
  qr_payload VARCHAR(255) NOT NULL,
  snapshot_json LONGTEXT NOT NULL,
  snapshot_hash VARCHAR(64) NOT NULL,
  document_sha256 VARCHAR(64) DEFAULT '',
  weighted_average DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  total_coefficient DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  subject_count INT NOT NULL DEFAULT 0,
  status ENUM('VALID','REVOKED') NOT NULL DEFAULT 'VALID',
  revoked_reason TEXT,
  issued_by BIGINT UNSIGNED NULL,
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_rc_student_term (school_id, student_id, academic_year_id, term),
  CONSTRAINT fk_rcr_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE,
  CONSTRAINT fk_rcr_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS report_card_scanner_configs (
  school_id BIGINT UNSIGNED PRIMARY KEY,
  scanner_enabled TINYINT(1) NOT NULL DEFAULT 1,
  allow_public_qr_verification TINYINT(1) NOT NULL DEFAULT 1,
  require_verification_code_for_internal TINYINT(1) NOT NULL DEFAULT 1,
  check_arithmetic_consistency TINYINT(1) NOT NULL DEFAULT 1,
  detect_visual_tampering TINYINT(1) NOT NULL DEFAULT 1,
  require_stamp_and_signature TINYINT(1) NOT NULL DEFAULT 1,
  detect_duplicate_file_hash TINYINT(1) NOT NULL DEFAULT 1,
  strict_student_name_match TINYINT(1) NOT NULL DEFAULT 1,
  max_subject_score DECIMAL(6,2) NOT NULL DEFAULT 20.00,
  min_passing_average DECIMAL(6,2) NOT NULL DEFAULT 10.00,
  average_tolerance DECIMAL(6,2) NOT NULL DEFAULT 0.35,
  auto_authentic_threshold INT NOT NULL DEFAULT 80,
  fraud_flag_threshold INT NOT NULL DEFAULT 50,
  issuer_declaration TEXT,
  updated_by BIGINT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_rcsc_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS report_card_scans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  scanned_by_user_id BIGINT UNSIGNED NULL,
  admission_id BIGINT UNSIGNED NULL,
  student_id BIGINT UNSIGNED NULL,
  matched_record_id BIGINT UNSIGNED NULL,
  scan_source ENUM('UPLOAD','CAMERA','QR_CODE','ADMISSION_DOC') NOT NULL DEFAULT 'UPLOAD',
  original_filename VARCHAR(255) DEFAULT '',
  stored_filename VARCHAR(255) DEFAULT '',
  file_sha256 VARCHAR(64) DEFAULT '',
  entered_verification_code VARCHAR(80) DEFAULT '',
  extracted_verification_code VARCHAR(80) DEFAULT '',
  extracted_student_name VARCHAR(180) DEFAULT '',
  extracted_school_name VARCHAR(200) DEFAULT '',
  extracted_academic_year VARCHAR(40) DEFAULT '',
  extracted_term VARCHAR(64) DEFAULT '',
  extracted_class_level VARCHAR(120) DEFAULT '',
  claimed_average DECIMAL(6,2) NULL,
  recomputed_average DECIMAL(6,2) NULL,
  extracted_subjects_json LONGTEXT,
  checks_json LONGTEXT,
  fraud_flags_json LONGTEXT,
  trust_score INT NOT NULL DEFAULT 0,
  verdict ENUM('AUTHENTIC','SUSPICIOUS_REVIEW','FRAUD_DETECTED','UNVERIFIED_EXTERNAL') NOT NULL,
  review_status ENUM('PENDING','CONFIRMED_LEGITIMATE','CONFIRMED_FRAUD') NOT NULL DEFAULT 'PENDING',
  review_notes TEXT,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rcs_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO schema_migrations (version, description)
VALUES ('002_expanded_academics_fees_branding_scanner', 'Expanded pathways, trades, streams, branding, signatures, CMS pages, and report card anti-fraud scanner');
