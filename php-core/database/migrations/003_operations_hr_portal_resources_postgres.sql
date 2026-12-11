-- KRR GLOBAL Non-Destructive Migration 003 (PostgreSQL 14+)
-- Adds password reset tokens, HR departments/staff/attendance, leave requests, timetable,
-- school events, discipline, messaging, student portal user linkage, and campus modules.

ALTER TABLE students ADD COLUMN IF NOT EXISTS user_id BIGINT NULL REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS departments (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  code VARCHAR(48) NOT NULL,
  name_en VARCHAR(180) NOT NULL,
  name_fr VARCHAR(180) DEFAULT '',
  head_user_id BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, code)
);

CREATE TABLE IF NOT EXISTS staff_profiles (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  department_id BIGINT NULL REFERENCES departments(id) ON DELETE SET NULL,
  staff_code VARCHAR(64) DEFAULT '',
  job_title VARCHAR(160) DEFAULT '',
  employment_type VARCHAR(64) NOT NULL DEFAULT 'FULL_TIME',
  employment_status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
  hire_date VARCHAR(32) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_attendance (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  status VARCHAR(32) NOT NULL,
  note TEXT DEFAULT '',
  recorded_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, user_id, attendance_date)
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  requester_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id BIGINT NULL REFERENCES students(id) ON DELETE CASCADE,
  leave_type VARCHAR(64) NOT NULL DEFAULT 'MEDICAL',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
  reviewed_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NULL,
  review_note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS timetable_slots (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  academic_year_id BIGINT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  teacher_user_id BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  day_of_week SMALLINT NOT NULL,
  start_time VARCHAR(16) NOT NULL,
  end_time VARCHAR(16) NOT NULL,
  room_label VARCHAR(80) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS school_events (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  title_en VARCHAR(220) NOT NULL,
  title_fr VARCHAR(220) DEFAULT '',
  event_type VARCHAR(64) NOT NULL DEFAULT 'ACADEMIC',
  start_date DATE NOT NULL,
  end_date VARCHAR(32) DEFAULT '',
  location VARCHAR(180) DEFAULT '',
  description TEXT DEFAULT '',
  is_public SMALLINT NOT NULL DEFAULT 1,
  created_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS disciplinary_records (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  incident_date DATE NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'CONDUCT',
  severity VARCHAR(32) NOT NULL DEFAULT 'LOW',
  description TEXT NOT NULL,
  action_taken TEXT DEFAULT '',
  parent_notified SMALLINT NOT NULL DEFAULT 0,
  recorded_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portal_messages (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  sender_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_user_id BIGINT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id BIGINT NULL REFERENCES students(id) ON DELETE SET NULL,
  subject VARCHAR(220) NOT NULL,
  body TEXT NOT NULL,
  is_read SMALLINT NOT NULL DEFAULT 0,
  read_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS school_module_settings (
  school_id BIGINT PRIMARY KEY REFERENCES schools(id) ON DELETE CASCADE,
  library_enabled SMALLINT NOT NULL DEFAULT 1,
  resources_enabled SMALLINT NOT NULL DEFAULT 1,
  transport_enabled SMALLINT NOT NULL DEFAULT 1,
  boarding_enabled SMALLINT NOT NULL DEFAULT 1,
  messaging_enabled SMALLINT NOT NULL DEFAULT 1,
  timetable_enabled SMALLINT NOT NULL DEFAULT 1,
  hr_attendance_enabled SMALLINT NOT NULL DEFAULT 1,
  updated_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS library_books (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  title VARCHAR(220) NOT NULL,
  author VARCHAR(180) DEFAULT '',
  isbn VARCHAR(64) DEFAULT '',
  category VARCHAR(80) DEFAULT 'General',
  copies_total INTEGER NOT NULL DEFAULT 1,
  copies_available INTEGER NOT NULL DEFAULT 1,
  shelf_code VARCHAR(64) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS library_loans (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  book_id BIGINT NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
  student_id BIGINT NULL REFERENCES students(id) ON DELETE CASCADE,
  borrower_user_id BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  borrowed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  due_date DATE NOT NULL,
  returned_at TIMESTAMPTZ NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'BORROWED',
  issued_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS school_resources (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id BIGINT NULL REFERENCES classes(id) ON DELETE SET NULL,
  subject_id BIGINT NULL REFERENCES subjects(id) ON DELETE SET NULL,
  title VARCHAR(220) NOT NULL,
  resource_type VARCHAR(64) NOT NULL DEFAULT 'STUDY_GUIDE',
  url_or_ref VARCHAR(512) NOT NULL,
  description TEXT DEFAULT '',
  is_public SMALLINT NOT NULL DEFAULT 0,
  uploaded_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transport_routes (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  route_name VARCHAR(180) NOT NULL,
  driver_name VARCHAR(160) DEFAULT '',
  driver_phone VARCHAR(64) DEFAULT '',
  vehicle_plate VARCHAR(64) DEFAULT '',
  annual_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  stops_summary TEXT DEFAULT '',
  is_active SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transport_allocations (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  route_id BIGINT NOT NULL REFERENCES transport_routes(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  pickup_stop VARCHAR(180) DEFAULT '',
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, student_id)
);

CREATE TABLE IF NOT EXISTS boarding_allocations (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  dormitory_name VARCHAR(160) NOT NULL,
  room_number VARCHAR(64) NOT NULL,
  bed_number VARCHAR(64) DEFAULT '',
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(school_id, student_id)
);

INSERT INTO schema_migrations (version, description)
VALUES ('003_operations_hr_portal_modules', 'Password reset, HR, attendance, leave, timetable, events, discipline, messaging, student portal, and campus modules')
ON CONFLICT (version) DO NOTHING;
