-- KRR GLOBAL Non-Destructive Migration 005 (MySQL 8.0+ / MariaDB 10.6+)
-- Teacher Management, Multi-Component Student Assessments, Marks Review Workflow & Digital Report Cards
-- Safe on both Oracle MySQL 8+ and MariaDB 10.6+ (idempotent column checks via INFORMATION_SCHEMA).

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(80) PRIMARY KEY,
  description VARCHAR(255) NOT NULL,
  applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subjects (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(160) NOT NULL,
  coefficient DECIMAL(5,2) NOT NULL DEFAULT 1.00,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_subject_code (school_id, code),
  CONSTRAINT fk_subj_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS teacher_assignments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  teacher_user_id BIGINT UNSIGNED NOT NULL,
  academic_year_id BIGINT UNSIGNED NOT NULL,
  class_id BIGINT UNSIGNED NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  is_class_master TINYINT(1) NOT NULL DEFAULT 0,
  term VARCHAR(40) NOT NULL DEFAULT 'ALL',
  marks_deadline VARCHAR(40) DEFAULT '',
  notes TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_teacher_alloc (school_id, teacher_user_id, academic_year_id, class_id, subject_id),
  CONSTRAINT fk_ta_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE,
  CONSTRAINT fk_ta_user FOREIGN KEY (teacher_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ta_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  CONSTRAINT fk_ta_subj FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS academic_results (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  academic_year_id BIGINT UNSIGNED NOT NULL,
  class_id BIGINT UNSIGNED NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  term VARCHAR(40) NOT NULL,
  ca_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  class_test_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  assignment_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  practical_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  exam_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  total_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  max_score DECIMAL(6,2) NOT NULL DEFAULT 20.00,
  percentage DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  assessment_type VARCHAR(40) NOT NULL DEFAULT 'TERM_COMPOSITE',
  assessment_date VARCHAR(32) DEFAULT '',
  grade_letter VARCHAR(10) NOT NULL DEFAULT '',
  teacher_remark TEXT,
  submission_status ENUM('DRAFT','SUBMITTED','APPROVED','RETURNED_FOR_CORRECTION','PUBLISHED') NOT NULL DEFAULT 'DRAFT',
  submitted_at DATETIME NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  review_note TEXT,
  recorded_by BIGINT UNSIGNED NULL,
  published_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_acad_res (student_id, academic_year_id, subject_id, term),
  KEY idx_acad_res_status (school_id, class_id, subject_id, term, submission_status),
  CONSTRAINT fk_ar_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE,
  CONSTRAINT fk_ar_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_ar_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS student_assessments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  academic_year_id BIGINT UNSIGNED NOT NULL,
  class_id BIGINT UNSIGNED NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  teacher_user_id BIGINT UNSIGNED NOT NULL,
  term VARCHAR(40) NOT NULL,
  assessment_type ENUM('CONTINUOUS_ASSESSMENT','CLASS_TEST','ASSIGNMENT','PRACTICAL','EXAM','TERM_COMPOSITE') NOT NULL DEFAULT 'TERM_COMPOSITE',
  title VARCHAR(180) NOT NULL DEFAULT '',
  assessment_date VARCHAR(32) NOT NULL DEFAULT '',
  obtained_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  max_score DECIMAL(6,2) NOT NULL DEFAULT 20.00,
  percentage DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  grade_letter VARCHAR(10) NOT NULL DEFAULT '',
  teacher_comment TEXT,
  submission_status ENUM('DRAFT','SUBMITTED','APPROVED','RETURNED_FOR_CORRECTION','PUBLISHED') NOT NULL DEFAULT 'DRAFT',
  submitted_at DATETIME NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  review_note TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_stu_assess_scope (school_id, teacher_user_id, class_id, subject_id, term),
  CONSTRAINT fk_sa_assess_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE,
  CONSTRAINT fk_sa_assess_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  CONSTRAINT fk_sa_assess_teacher FOREIGN KEY (teacher_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS marks_submission_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id BIGINT UNSIGNED NOT NULL,
  teacher_user_id BIGINT UNSIGNED NULL,
  academic_year_id BIGINT UNSIGNED NULL,
  class_id BIGINT UNSIGNED NULL,
  subject_id BIGINT UNSIGNED NULL,
  term VARCHAR(40) NOT NULL DEFAULT '',
  action ENUM('SAVED_DRAFT','SUBMITTED','APPROVED','RETURNED_FOR_CORRECTION','PUBLISHED') NOT NULL,
  entries_count INT NOT NULL DEFAULT 0,
  status_snapshot VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
  note TEXT,
  actor_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_marks_logs_school (school_id, teacher_user_id, created_at),
  CONSTRAINT fk_msl_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Safely add qualifications and specialization columns to staff_profiles if missing (compatible with MySQL 8 & MariaDB)
SET @col_qual_exists = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'staff_profiles' AND COLUMN_NAME = 'qualifications'
);
SET @sql_qual = IF(@col_qual_exists = 0, 'ALTER TABLE staff_profiles ADD COLUMN qualifications TEXT', 'SELECT 1');
PREPARE stmt_qual FROM @sql_qual;
EXECUTE stmt_qual;
DEALLOCATE PREPARE stmt_qual;

SET @col_spec_exists = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'staff_profiles' AND COLUMN_NAME = 'specialization'
);
SET @sql_spec = IF(@col_spec_exists = 0, 'ALTER TABLE staff_profiles ADD COLUMN specialization TEXT', 'SELECT 1');
PREPARE stmt_spec FROM @sql_spec;
EXECUTE stmt_spec;
DEALLOCATE PREPARE stmt_spec;

INSERT IGNORE INTO schema_migrations (version, description)
VALUES (
  '005_teacher_management_assessments',
  'Teacher provisioning extensions, multi-component student assessments, marks draft/submission/review workflow, and digital report card metadata'
);
