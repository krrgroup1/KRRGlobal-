-- KRR GLOBAL Non-Destructive Migration 005 (PostgreSQL 14+)
-- Teacher Management, Multi-Component Student Assessments, Marks Review Workflow & Digital Report Cards

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(80) PRIMARY KEY,
  description VARCHAR(255) NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subjects (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(160) NOT NULL,
  coefficient NUMERIC(5,2) NOT NULL DEFAULT 1.00,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, code)
);

CREATE TABLE IF NOT EXISTS teacher_assignments (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  teacher_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  academic_year_id BIGINT NOT NULL,
  class_id BIGINT NOT NULL,
  subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  is_class_master BOOLEAN NOT NULL DEFAULT FALSE,
  term VARCHAR(40) NOT NULL DEFAULT 'ALL',
  marks_deadline VARCHAR(40) DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, teacher_user_id, academic_year_id, class_id, subject_id)
);

CREATE TABLE IF NOT EXISTS academic_results (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL,
  academic_year_id BIGINT NOT NULL,
  class_id BIGINT NOT NULL,
  subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  term VARCHAR(40) NOT NULL,
  ca_score NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  class_test_score NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  assignment_score NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  practical_score NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  exam_score NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  total_score NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  max_score NUMERIC(6,2) NOT NULL DEFAULT 20.00,
  percentage NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  assessment_type VARCHAR(40) NOT NULL DEFAULT 'TERM_COMPOSITE',
  assessment_date VARCHAR(32) DEFAULT '',
  grade_letter VARCHAR(10) NOT NULL DEFAULT '',
  teacher_remark TEXT DEFAULT '',
  submission_status VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
  submitted_at TIMESTAMPTZ NULL,
  reviewed_by BIGINT NULL,
  reviewed_at TIMESTAMPTZ NULL,
  review_note TEXT DEFAULT '',
  recorded_by BIGINT NULL,
  published_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, academic_year_id, subject_id, term)
);

CREATE TABLE IF NOT EXISTS student_assessments (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL,
  academic_year_id BIGINT NOT NULL,
  class_id BIGINT NOT NULL,
  subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  teacher_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  term VARCHAR(40) NOT NULL,
  assessment_type VARCHAR(32) NOT NULL DEFAULT 'TERM_COMPOSITE',
  title VARCHAR(180) NOT NULL DEFAULT '',
  assessment_date VARCHAR(32) NOT NULL DEFAULT '',
  obtained_score NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  max_score NUMERIC(6,2) NOT NULL DEFAULT 20.00,
  percentage NUMERIC(6,2) NOT NULL DEFAULT 0.00,
  grade_letter VARCHAR(10) NOT NULL DEFAULT '',
  teacher_comment TEXT DEFAULT '',
  submission_status VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
  submitted_at TIMESTAMPTZ NULL,
  reviewed_by BIGINT NULL,
  reviewed_at TIMESTAMPTZ NULL,
  review_note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS marks_submission_logs (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  teacher_user_id BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  academic_year_id BIGINT NULL,
  class_id BIGINT NULL,
  subject_id BIGINT NULL,
  term VARCHAR(40) NOT NULL DEFAULT '',
  action VARCHAR(32) NOT NULL,
  entries_count INTEGER NOT NULL DEFAULT 0,
  status_snapshot VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
  note TEXT DEFAULT '',
  actor_user_id BIGINT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE staff_profiles ADD COLUMN IF NOT EXISTS qualifications TEXT DEFAULT '';
ALTER TABLE staff_profiles ADD COLUMN IF NOT EXISTS specialization TEXT DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_stu_assess_scope ON student_assessments(school_id, teacher_user_id, class_id, subject_id, term);
CREATE INDEX IF NOT EXISTS idx_marks_logs_school ON marks_submission_logs(school_id, teacher_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_acad_res_status ON academic_results(school_id, class_id, subject_id, term, submission_status);

INSERT INTO schema_migrations (version, description)
VALUES (
  '005_teacher_management_assessments',
  'Teacher provisioning extensions, multi-component student assessments, marks draft/submission/review workflow, and digital report card metadata'
)
ON CONFLICT (version) DO NOTHING;
