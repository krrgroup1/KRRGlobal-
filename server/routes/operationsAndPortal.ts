import crypto from 'crypto';
import { Router } from 'express';
import { db, logAudit } from '../db.ts';
import {
  authenticate,
  escapeHtml,
  hashPassword,
  hashToken,
  rateLimit,
  requireRoles,
  requireSchoolContext,
  verifyPassword,
} from '../security.ts';
import { sendEmailNotification } from '../services/notificationService.ts';
import { getEffectiveSchoolSubscription } from '../services/saasService.ts';

export const operationsAndPortalRouter = Router();

const EXEC_ADMIN_ROLES = ['platform_super_admin', 'school_owner', 'principal'] as const;
const ACADEMIC_STAFF_ROLES = ['platform_super_admin', 'school_owner', 'principal', 'teacher'] as const;

export function getOrInitModuleSettings(schoolId: number) {
  db.prepare(`INSERT OR IGNORE INTO school_module_settings (school_id) VALUES (?)`).run(schoolId);
  return db.prepare(`SELECT * FROM school_module_settings WHERE school_id = ?`).get(schoolId) as {
    school_id: number;
    library_enabled: number;
    resources_enabled: number;
    transport_enabled: number;
    boarding_enabled: number;
    messaging_enabled: number;
    timetable_enabled: number;
    hr_attendance_enabled: number;
  };
}

const FLAG_TO_PLAN_MODULE: Record<string, string> = {
  library_enabled: 'library',
  resources_enabled: 'resources',
  transport_enabled: 'transport',
  boarding_enabled: 'boarding',
  messaging_enabled: 'messaging',
  timetable_enabled: 'timetable',
  hr_attendance_enabled: 'hr_attendance',
};

function assertModuleEnabled(schoolId: number, flag: keyof Omit<ReturnType<typeof getOrInitModuleSettings>, 'school_id'>): boolean {
  const settings = getOrInitModuleSettings(schoolId);
  if (!settings[flag]) return false;
  const subStatus = getEffectiveSchoolSubscription(schoolId);
  if (subStatus.isSuspendedBlocked || subStatus.isExpiredBlocked) return false;
  const modKey = FLAG_TO_PLAN_MODULE[flag];
  if (modKey && subStatus.limits.allowedModules[modKey] === false) return false;
  return true;
}

function getParentForUser(schoolId: number, userId: number) {
  return db
    .prepare(`SELECT * FROM parents WHERE school_id = ? AND user_id = ?`)
    .get(schoolId, userId) as { id: number; full_name: string } | undefined;
}

// ---------------------------------------------------------------------------
// 1. PASSWORD CHANGE, FORGOT PASSWORD & RESET PASSWORD
// ---------------------------------------------------------------------------

operationsAndPortalRouter.post('/auth/change-password', authenticate, rateLimit(15, 60_000), (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  if (!currentPassword || !newPassword || String(newPassword).length < 8) {
    res.status(400).json({ error: 'Current password and new password (min 8 chars) are required.' });
    return;
  }

  const userRow = db
    .prepare(`SELECT id, school_id, password_hash FROM users WHERE id = ?`)
    .get(req.user!.id) as { id: number; school_id: number | null; password_hash: string } | undefined;

  if (!userRow || !verifyPassword(String(currentPassword), userRow.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  const newHash = hashPassword(String(newPassword));
  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(newHash, userRow.id);
    // Invalidate other active sessions when password changes
    const currentToken = req.headers.authorization?.slice(7).trim();
    if (currentToken) {
      db.prepare(`DELETE FROM sessions WHERE user_id = ? AND token_hash != ?`).run(userRow.id, hashToken(currentToken));
    }
    logAudit({
      schoolId: userRow.school_id,
      actorUserId: userRow.id,
      entityType: 'user_security',
      entityId: userRow.id,
      action: 'PASSWORD_CHANGED',
      ipAddress: req.ip,
    });
  })();

  res.json({ ok: true });
});

operationsAndPortalRouter.post('/auth/forgot-password', rateLimit(10, 60_000), async (req, res) => {
  const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
  if (!cleanEmail) {
    res.status(400).json({ error: 'Valid account email address is required.' });
    return;
  }

  const userRow = db
    .prepare(`SELECT id, school_id, full_name, email, is_active FROM users WHERE email = ?`)
    .get(cleanEmail) as
    | { id: number; school_id: number | null; full_name: string; email: string; is_active: number }
    | undefined;

  // Never disclose account existence and NEVER return raw reset tokens in HTTP JSON
  if (userRow && userRow.is_active) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    db.prepare(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)`
    ).run(userRow.id, tokenHash, expiresAt);

    const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
    const resetLink = `${baseUrl}/?reset_token=${encodeURIComponent(rawToken)}`;

    await sendEmailNotification({
      schoolId: userRow.school_id,
      to: userRow.email,
      subject: 'KRR GLOBAL — Password Reset Request',
      category: 'PASSWORD_RESET',
      html: `<p>Dear ${escapeHtml(userRow.full_name)},</p>
             <p>A password reset was requested for your KRR GLOBAL account. Use the single-use link below within 60 minutes:</p>
             <p><a href="${escapeHtml(resetLink)}">${escapeHtml(resetLink)}</a></p>
             <p>If you did not request this reset, you can safely ignore this message.</p>`,
    });

    logAudit({
      schoolId: userRow.school_id,
      actorUserId: userRow.id,
      entityType: 'user_security',
      entityId: userRow.id,
      action: 'PASSWORD_RESET_REQUESTED',
      ipAddress: req.ip,
    });
  }

  res.json({
    ok: true,
    message: 'If an active account matches that email, password reset instructions have been processed.',
  });
});

operationsAndPortalRouter.post('/auth/reset-password', rateLimit(10, 60_000), (req, res) => {
  const { token, newPassword } = req.body ?? {};
  if (!token || !newPassword || String(newPassword).length < 8) {
    res.status(400).json({ error: 'Valid reset token and new password (min 8 chars) are required.' });
    return;
  }

  const tokenHash = hashToken(String(token).trim());
  const row = db
    .prepare(
      `SELECT prt.*, u.school_id, u.is_active
       FROM password_reset_tokens prt
       JOIN users u ON u.id = prt.user_id
       WHERE prt.token_hash = ?`
    )
    .get(tokenHash) as
    | { id: number; user_id: number; school_id: number | null; expires_at: string; used_at: string | null; is_active: number }
    | undefined;

  if (!row || !row.is_active || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Reset token is invalid or has expired.' });
    return;
  }

  const newHash = hashPassword(String(newPassword));
  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(newHash, row.user_id);
    db.prepare(`UPDATE password_reset_tokens SET used_at = datetime('now') WHERE id = ?`).run(row.id);
    // Security: revoke all existing bearer sessions after password reset
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(row.user_id);
    logAudit({
      schoolId: row.school_id,
      actorUserId: row.user_id,
      entityType: 'user_security',
      entityId: row.user_id,
      action: 'PASSWORD_RESET_COMPLETED',
      ipAddress: req.ip,
    });
  })();

  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// 2. CONFIGURABLE SCHOOL MODULE SETTINGS
// ---------------------------------------------------------------------------

operationsAndPortalRouter.get('/school/modules', authenticate, requireSchoolContext, (req, res) => {
  const modules = getOrInitModuleSettings(req.effectiveSchoolId!);
  res.json({ modules });
});

operationsAndPortalRouter.put(
  '/school/modules',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const current = getOrInitModuleSettings(sid);
    const {
      libraryEnabled,
      resourcesEnabled,
      transportEnabled,
      boardingEnabled,
      messagingEnabled,
      timetableEnabled,
      hrAttendanceEnabled,
    } = req.body ?? {};

    db.prepare(
      `UPDATE school_module_settings SET
        library_enabled = ?,
        resources_enabled = ?,
        transport_enabled = ?,
        boarding_enabled = ?,
        messaging_enabled = ?,
        timetable_enabled = ?,
        hr_attendance_enabled = ?,
        updated_by = ?,
        updated_at = datetime('now')
       WHERE school_id = ?`
    ).run(
      libraryEnabled === undefined ? current.library_enabled : libraryEnabled ? 1 : 0,
      resourcesEnabled === undefined ? current.resources_enabled : resourcesEnabled ? 1 : 0,
      transportEnabled === undefined ? current.transport_enabled : transportEnabled ? 1 : 0,
      boardingEnabled === undefined ? current.boarding_enabled : boardingEnabled ? 1 : 0,
      messagingEnabled === undefined ? current.messaging_enabled : messagingEnabled ? 1 : 0,
      timetableEnabled === undefined ? current.timetable_enabled : timetableEnabled ? 1 : 0,
      hrAttendanceEnabled === undefined ? current.hr_attendance_enabled : hrAttendanceEnabled ? 1 : 0,
      req.user!.id,
      sid
    );

    const modules = getOrInitModuleSettings(sid);
    res.json({ modules });
  }
);

// ---------------------------------------------------------------------------
// 3. STUDENT PORTAL ACCOUNT PROVISIONING & STUDENT PORTAL DATA
// ---------------------------------------------------------------------------

operationsAndPortalRouter.post(
  '/school/students/:id/account',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const studentId = Number(req.params.id);
    const { email, password, language } = req.body ?? {};

    if (!email || !password || String(password).length < 8) {
      res.status(400).json({ error: 'Student login email and password (min 8 chars) are required.' });
      return;
    }

    const student = db
      .prepare(`SELECT * FROM students WHERE id = ? AND school_id = ?`)
      .get(studentId, sid) as { id: number; full_name: string; user_id: number | null; student_reg_no: string } | undefined;

    if (!student) {
      res.status(404).json({ error: 'Student not found in this school.' });
      return;
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existingEmail = db
      .prepare(`SELECT id FROM users WHERE email = ? AND (? IS NULL OR id != ?)`)
      .get(cleanEmail, student.user_id, student.user_id);
    if (existingEmail) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const userId = db.transaction(() => {
      if (student.user_id) {
        db.prepare(`UPDATE users SET email = ?, password_hash = ?, language = ? WHERE id = ? AND school_id = ?`).run(
          cleanEmail,
          hashPassword(String(password)),
          language === 'fr' ? 'fr' : 'en',
          student.user_id,
          sid
        );
        return student.user_id;
      }

      const uRes = db
        .prepare(
          `INSERT INTO users (school_id, full_name, email, phone, password_hash, role, language)
           VALUES (?, ?, ?, '', ?, 'student', ?)`
        )
        .run(sid, student.full_name, cleanEmail, hashPassword(String(password)), language === 'fr' ? 'fr' : 'en');
      const uid = Number(uRes.lastInsertRowid);
      db.prepare(`UPDATE students SET user_id = ? WHERE id = ? AND school_id = ?`).run(uid, student.id, sid);

      logAudit({
        schoolId: sid,
        actorUserId: req.user!.id,
        entityType: 'student_portal_account',
        entityId: student.id,
        action: 'STUDENT_PORTAL_LOGIN_PROVISIONED',
        details: { studentRegNo: student.student_reg_no, email: cleanEmail },
        ipAddress: req.ip,
      });

      return uid;
    })();

    res.status(201).json({ userId, email: cleanEmail, studentId: student.id });
  }
);

operationsAndPortalRouter.get(
  '/student/portal',
  authenticate,
  requireSchoolContext,
  requireRoles('student'),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const student = db
      .prepare(
        `SELECT st.*, c.name AS class_name, c.section AS class_section, ay.name AS academic_year_name,
                tt.code AS trade_code, tt.name_en AS trade_name,
                es.code AS stream_code, es.name_en AS stream_name
         FROM students st
         LEFT JOIN classes c ON c.id = st.class_id
         LEFT JOIN academic_years ay ON ay.id = st.academic_year_id
         LEFT JOIN technical_trades tt ON tt.id = COALESCE(st.trade_id, c.trade_id)
         LEFT JOIN education_streams es ON es.id = COALESCE(st.stream_id, c.stream_id)
         WHERE st.school_id = ? AND st.user_id = ?`
      )
      .get(sid, req.user!.id) as (Record<string, unknown> & { id: number; class_id: number | null }) | undefined;

    if (!student) {
      res.status(404).json({ error: 'Student profile is not yet linked to this login.' });
      return;
    }

    const timetable = student.class_id
      ? db
          .prepare(
            `SELECT ts.*, c.name AS class_name, s.name AS subject_name, u.full_name AS teacher_name
             FROM timetable_slots ts
             JOIN classes c ON c.id = ts.class_id
             JOIN subjects s ON s.id = ts.subject_id
             LEFT JOIN users u ON u.id = ts.teacher_user_id
             WHERE ts.school_id = ? AND ts.class_id = ?
             ORDER BY ts.day_of_week ASC, ts.start_time ASC`
          )
          .all(sid, student.class_id)
      : [];

    const results = db
      .prepare(
        `SELECT ar.*, COALESCE(NULLIF(ar.subject_name_snapshot, ''), s.name) AS subject_name,
                s.code AS subject_code,
                COALESCE(NULLIF(ar.coefficient_snapshot, 0), s.coefficient) AS coefficient
         FROM academic_results ar
         JOIN subjects s ON s.id = ar.subject_id
         WHERE ar.school_id = ? AND ar.student_id = ? AND ar.is_published = 1
         ORDER BY ar.term ASC, subject_name ASC`
      )
      .all(sid, student.id);

    const attendance = db
      .prepare(
        `SELECT att.*, c.name AS class_name
         FROM attendance att
         LEFT JOIN classes c ON c.id = att.class_id
         WHERE att.school_id = ? AND att.student_id = ?
         ORDER BY att.attendance_date DESC LIMIT 60`
      )
      .all(sid, student.id);

    const invoices = db
      .prepare(
        `SELECT inv.id, inv.invoice_number, inv.title, inv.category, inv.total_amount, inv.confirmed_paid, inv.status, inv.due_date
         FROM student_invoices inv
         WHERE inv.school_id = ? AND inv.student_id = ? AND inv.status != 'CANCELLED'
         ORDER BY inv.due_date ASC`
      )
      .all(sid, student.id) as Array<{ total_amount: number; confirmed_paid: number }>;

    const totalFees = invoices.reduce((s, i) => s + Number(i.total_amount || 0), 0);
    const totalPaid = invoices.reduce((s, i) => s + Number(i.confirmed_paid || 0), 0);

    const events = db
      .prepare(`SELECT * FROM school_events WHERE school_id = ? ORDER BY start_date ASC LIMIT 25`)
      .all(sid);

    const messages = db
      .prepare(
        `SELECT pm.*, su.full_name AS sender_name, ru.full_name AS recipient_name
         FROM portal_messages pm
         JOIN users su ON su.id = pm.sender_user_id
         LEFT JOIN users ru ON ru.id = pm.recipient_user_id
         WHERE pm.school_id = ? AND (pm.sender_user_id = ? OR pm.recipient_user_id = ?)
         ORDER BY pm.created_at DESC LIMIT 50`
      )
      .all(sid, req.user!.id, req.user!.id);

    const modules = getOrInitModuleSettings(sid);
    const resources = modules.resources_enabled
      ? db
          .prepare(
            `SELECT sr.*, c.name AS class_name, s.name AS subject_name
             FROM school_resources sr
             LEFT JOIN classes c ON c.id = sr.class_id
             LEFT JOIN subjects s ON s.id = sr.subject_id
             WHERE sr.school_id = ? AND (sr.class_id IS NULL OR sr.class_id = ?)
             ORDER BY sr.created_at DESC`
          )
          .all(sid, student.class_id)
      : [];

    res.json({
      student,
      timetable,
      results,
      attendance,
      invoices,
      feeSummary: {
        totalFees,
        totalPaid,
        balance: Math.max(0, totalFees - totalPaid),
      },
      events,
      messages,
      resources,
      modules,
    });
  }
);

// ---------------------------------------------------------------------------
// 4. ATTENDANCE REGISTERS, HR, DEPARTMENTS & STAFF ATTENDANCE
// ---------------------------------------------------------------------------

operationsAndPortalRouter.get('/school/attendance', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const classId = req.query.classId ? Number(req.query.classId) : null;
  const date = req.query.date ? String(req.query.date) : null;

  let where = `att.school_id = ?`;
  const params: unknown[] = [sid];

  if (req.user!.role === 'parent') {
    const parent = getParentForUser(sid, req.user!.id);
    if (!parent) {
      res.json({ records: [] });
      return;
    }
    where += ` AND st.parent_id = ?`;
    params.push(parent.id);
  } else if (req.user!.role === 'student') {
    where += ` AND st.user_id = ?`;
    params.push(req.user!.id);
  } else if (req.user!.role === 'teacher') {
    where += ` AND att.class_id IN (SELECT class_id FROM teacher_assignments WHERE school_id = ? AND teacher_user_id = ? AND COALESCE(is_active,1) = 1)`;
    params.push(sid, req.user!.id);
  } else if (!['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Access denied to attendance registers.' });
    return;
  }

  if (classId) {
    where += ` AND att.class_id = ?`;
    params.push(classId);
  }
  if (date) {
    where += ` AND att.attendance_date = ?`;
    params.push(date);
  }

  const records = db
    .prepare(
      `SELECT att.*, st.full_name AS student_name, st.student_reg_no, c.name AS class_name
       FROM attendance att
       JOIN students st ON st.id = att.student_id
       LEFT JOIN classes c ON c.id = att.class_id
       WHERE ${where}
       ORDER BY att.attendance_date DESC, st.full_name ASC
       LIMIT 200`
    )
    .all(...params);

  res.json({ records });
});

operationsAndPortalRouter.post(
  '/school/attendance/bulk',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_STAFF_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const { classId, attendanceDate, records } = req.body ?? {};
    const targetClassId = Number(classId);
    const targetDate = String(attendanceDate || new Date().toISOString().slice(0, 10));

    if (!targetClassId || !Array.isArray(records) || records.length === 0) {
      res.status(400).json({ error: 'classId and non-empty records array are required.' });
      return;
    }

    if (req.user!.role === 'teacher') {
      const assigned = db
        .prepare(
          `SELECT id FROM teacher_assignments
           WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND COALESCE(is_active, 1) = 1`
        )
        .get(sid, req.user!.id, targetClassId);
      if (!assigned) {
        res.status(403).json({ error: 'Teachers may only record attendance for assigned classes.' });
        return;
      }
    }

    const cls = db
      .prepare(`SELECT id, academic_year_id FROM classes WHERE id = ? AND school_id = ?`)
      .get(targetClassId, sid) as { id: number; academic_year_id: number } | undefined;
    if (!cls) {
      res.status(404).json({ error: 'Class not found in this school.' });
      return;
    }

    const upsert = db.prepare(
      `INSERT INTO attendance (school_id, student_id, class_id, academic_year_id, attendance_date, status, note, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(school_id, student_id, attendance_date) DO UPDATE SET
         status = excluded.status,
         note = excluded.note,
         recorded_by = excluded.recorded_by`
    );

    let saved = 0;
    db.transaction(() => {
      for (const item of records as Array<{ studentId: number; status: string; note?: string }>) {
        if (!['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].includes(String(item.status))) {
          throw new Error('INVALID_ATTENDANCE_STATUS');
        }
        const stu = db
          .prepare(`SELECT id FROM students WHERE id = ? AND school_id = ? AND class_id = ?`)
          .get(Number(item.studentId), sid, targetClassId);
        if (!stu) continue;
        upsert.run(sid, Number(item.studentId), targetClassId, cls.academic_year_id, targetDate, item.status, String(item.note || '').trim(), req.user!.id);
        saved += 1;
      }
    })();

    res.status(201).json({ ok: true, saved });
  }
);

operationsAndPortalRouter.get('/school/departments', authenticate, requireSchoolContext, (req, res) => {
  const departments = db
    .prepare(
      `SELECT d.*, u.full_name AS head_name
       FROM departments d
       LEFT JOIN users u ON u.id = d.head_user_id
       WHERE d.school_id = ?
       ORDER BY d.name_en ASC`
    )
    .all(req.effectiveSchoolId);
  res.json({ departments });
});

operationsAndPortalRouter.post(
  '/school/departments',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    const { code, nameEn, nameFr, headUserId } = req.body ?? {};
    if (!code || !nameEn) {
      res.status(400).json({ error: 'Department code and nameEn are required.' });
      return;
    }
    const cleanCode = String(code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    try {
      const r = db
        .prepare(`INSERT INTO departments (school_id, code, name_en, name_fr, head_user_id) VALUES (?, ?, ?, ?, ?)`)
        .run(req.effectiveSchoolId, cleanCode, String(nameEn).trim(), String(nameFr || nameEn).trim(), headUserId ? Number(headUserId) : null);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: `Department code "${cleanCode}" already exists.` });
    }
  }
);

operationsAndPortalRouter.delete(
  '/school/departments/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    db.prepare(`DELETE FROM departments WHERE id = ? AND school_id = ?`).run(Number(req.params.id), req.effectiveSchoolId);
    res.json({ ok: true });
  }
);

operationsAndPortalRouter.patch(
  '/school/staff/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    const staffId = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const existing = db
      .prepare(`SELECT id, role, is_active FROM users WHERE id = ? AND school_id = ? AND role NOT IN ('parent', 'student')`)
      .get(staffId, sid) as { id: number; role: string; is_active: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    const { role, isActive, fullName, phone } = req.body ?? {};
    const validRoles = ['school_owner', 'principal', 'bursar', 'accountant', 'admissions_officer', 'teacher'];
    if (role !== undefined && !validRoles.includes(role)) {
      res.status(400).json({ error: 'Invalid staff role.' });
      return;
    }
    db.prepare(
      `UPDATE users SET
        role = COALESCE(?, role),
        is_active = COALESCE(?, is_active),
        full_name = COALESCE(?, full_name),
        phone = COALESCE(?, phone)
       WHERE id = ? AND school_id = ?`
    ).run(role ?? null, isActive === undefined ? null : isActive ? 1 : 0, fullName ?? null, phone ?? null, staffId, sid);
    res.json({ ok: true });
  }
);

operationsAndPortalRouter.put(
  '/school/staff/:id/profile',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const staffUserId = Number(req.params.id);
    const staff = db
      .prepare(`SELECT id FROM users WHERE id = ? AND school_id = ? AND role NOT IN ('parent', 'student')`)
      .get(staffUserId, sid);
    if (!staff) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    const { departmentId, staffCode, jobTitle, employmentType, employmentStatus, hireDate } = req.body ?? {};
    const validStatus = ['ACTIVE', 'ON_LEAVE', 'SUSPENDED', 'INACTIVE'].includes(String(employmentStatus || 'ACTIVE').toUpperCase())
      ? String(employmentStatus || 'ACTIVE').toUpperCase()
      : 'ACTIVE';
    db.prepare(
      `INSERT INTO staff_profiles (school_id, user_id, department_id, staff_code, job_title, employment_type, employment_status, hire_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         department_id = excluded.department_id,
         staff_code = excluded.staff_code,
         job_title = excluded.job_title,
         employment_type = excluded.employment_type,
         employment_status = excluded.employment_status,
         hire_date = excluded.hire_date,
         updated_at = datetime('now')`
    ).run(
      sid,
      staffUserId,
      departmentId ? Number(departmentId) : null,
      String(staffCode || '').trim(),
      String(jobTitle || '').trim(),
      String(employmentType || 'FULL_TIME').toUpperCase(),
      validStatus,
      String(hireDate || '').trim()
    );
    res.json({ ok: true });
  }
);

operationsAndPortalRouter.get(
  '/school/staff-attendance',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    if (!assertModuleEnabled(sid, 'hr_attendance_enabled')) {
      res.status(403).json({ error: 'HR attendance tracking module is disabled for this school.' });
      return;
    }
    const records = db
      .prepare(
        `SELECT sa.*, u.full_name AS staff_name, u.role AS staff_role
         FROM staff_attendance sa
         JOIN users u ON u.id = sa.user_id
         WHERE sa.school_id = ?
         ORDER BY sa.attendance_date DESC, u.full_name ASC
         LIMIT 150`
      )
      .all(sid);
    res.json({ records });
  }
);

operationsAndPortalRouter.post(
  '/school/staff-attendance',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    if (!assertModuleEnabled(sid, 'hr_attendance_enabled')) {
      res.status(403).json({ error: 'HR attendance tracking module is disabled for this school.' });
      return;
    }
    const { userId, attendanceDate, status, note } = req.body ?? {};
    if (!userId || !['PRESENT', 'ABSENT', 'LATE', 'ON_LEAVE'].includes(String(status))) {
      res.status(400).json({ error: 'Valid staff userId and attendance status are required.' });
      return;
    }
    const staff = db
      .prepare(`SELECT id FROM users WHERE id = ? AND school_id = ? AND role NOT IN ('parent', 'student')`)
      .get(Number(userId), sid);
    if (!staff) {
      res.status(404).json({ error: 'Staff member not found in this school.' });
      return;
    }
    db.prepare(
      `INSERT INTO staff_attendance (school_id, user_id, attendance_date, status, note, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(school_id, user_id, attendance_date) DO UPDATE SET
         status = excluded.status,
         note = excluded.note,
         recorded_by = excluded.recorded_by`
    ).run(
      sid,
      Number(userId),
      String(attendanceDate || new Date().toISOString().slice(0, 10)),
      status,
      String(note || '').trim(),
      req.user!.id
    );
    res.status(201).json({ ok: true });
  }
);

// ---------------------------------------------------------------------------
// 5. TIMETABLE, EVENTS, ANNOUNCEMENTS DELETE, LEAVE REQUESTS & DISCIPLINE
// ---------------------------------------------------------------------------

operationsAndPortalRouter.get('/school/timetable', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  if (!assertModuleEnabled(sid, 'timetable_enabled')) {
    res.json({ slots: [] });
    return;
  }

  let where = `ts.school_id = ?`;
  const params: unknown[] = [sid];

  if (req.user!.role === 'parent') {
    const p = getParentForUser(sid, req.user!.id);
    if (!p) {
      res.json({ slots: [] });
      return;
    }
    where += ` AND ts.class_id IN (SELECT class_id FROM students WHERE school_id = ? AND parent_id = ? AND class_id IS NOT NULL)`;
    params.push(sid, p.id);
  } else if (req.user!.role === 'student') {
    where += ` AND ts.class_id IN (SELECT class_id FROM students WHERE school_id = ? AND user_id = ? AND class_id IS NOT NULL)`;
    params.push(sid, req.user!.id);
  }

  if (req.query.classId) {
    where += ` AND ts.class_id = ?`;
    params.push(Number(req.query.classId));
  }

  const slots = db
    .prepare(
      `SELECT ts.*, c.name AS class_name, s.name AS subject_name, u.full_name AS teacher_name
       FROM timetable_slots ts
       JOIN classes c ON c.id = ts.class_id
       JOIN subjects s ON s.id = ts.subject_id
       LEFT JOIN users u ON u.id = ts.teacher_user_id
       WHERE ${where}
       ORDER BY ts.day_of_week ASC, ts.start_time ASC`
    )
    .all(...params);
  res.json({ slots });
});

operationsAndPortalRouter.post(
  '/school/timetable',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    if (!assertModuleEnabled(sid, 'timetable_enabled')) {
      res.status(403).json({ error: 'Timetable module is disabled for this school.' });
      return;
    }
    const { academicYearId, classId, subjectId, teacherUserId, dayOfWeek, startTime, endTime, roomLabel } = req.body ?? {};
    const dow = Number(dayOfWeek);
    if (!classId || !subjectId || dow < 1 || dow > 7 || !startTime || !endTime) {
      res.status(400).json({ error: 'classId, subjectId, dayOfWeek (1-7), startTime, and endTime are required.' });
      return;
    }
    const r = db
      .prepare(
        `INSERT INTO timetable_slots (
          school_id, academic_year_id, class_id, subject_id, teacher_user_id, day_of_week, start_time, end_time, room_label
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        sid,
        academicYearId ? Number(academicYearId) : null,
        Number(classId),
        Number(subjectId),
        teacherUserId ? Number(teacherUserId) : null,
        dow,
        String(startTime).trim(),
        String(endTime).trim(),
        String(roomLabel || '').trim()
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

operationsAndPortalRouter.delete(
  '/school/timetable/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    db.prepare(`DELETE FROM timetable_slots WHERE id = ? AND school_id = ?`).run(Number(req.params.id), req.effectiveSchoolId);
    res.json({ ok: true });
  }
);

operationsAndPortalRouter.get('/school/events', authenticate, requireSchoolContext, (req, res) => {
  const events = db
    .prepare(`SELECT * FROM school_events WHERE school_id = ? ORDER BY start_date ASC`)
    .all(req.effectiveSchoolId);
  res.json({ events });
});

operationsAndPortalRouter.post(
  '/school/events',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  (req, res) => {
    const { titleEn, titleFr, eventType, startDate, endDate, location, description, isPublic } = req.body ?? {};
    if (!titleEn || !startDate) {
      res.status(400).json({ error: 'Event titleEn and startDate are required.' });
      return;
    }
    const r = db
      .prepare(
        `INSERT INTO school_events (school_id, title_en, title_fr, event_type, start_date, end_date, location, description, is_public, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.effectiveSchoolId,
        String(titleEn).trim(),
        String(titleFr || titleEn).trim(),
        String(eventType || 'ACADEMIC').toUpperCase(),
        String(startDate).trim(),
        String(endDate || '').trim(),
        String(location || '').trim(),
        String(description || '').trim(),
        isPublic === false ? 0 : 1,
        req.user!.id
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

operationsAndPortalRouter.delete(
  '/school/events/:id',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  (req, res) => {
    db.prepare(`DELETE FROM school_events WHERE id = ? AND school_id = ?`).run(Number(req.params.id), req.effectiveSchoolId);
    res.json({ ok: true });
  }
);

operationsAndPortalRouter.get('/school/announcements', authenticate, requireSchoolContext, (req, res) => {
  const announcements = db
    .prepare(
      `SELECT id, title, body, is_public, created_at
       FROM announcements
       WHERE school_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 100`
    )
    .all(req.effectiveSchoolId);
  res.json({ announcements });
});

operationsAndPortalRouter.delete(
  '/school/announcements/:id',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  (req, res) => {
    db.prepare(`DELETE FROM announcements WHERE id = ? AND school_id = ?`).run(Number(req.params.id), req.effectiveSchoolId);
    res.json({ ok: true });
  }
);

operationsAndPortalRouter.get('/school/leave-requests', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  let where = `lr.school_id = ?`;
  const params: unknown[] = [sid];

  if (req.user!.role === 'parent') {
    const p = getParentForUser(sid, req.user!.id);
    where += ` AND (lr.requester_user_id = ? ${p ? 'OR st.parent_id = ?' : ''})`;
    params.push(req.user!.id);
    if (p) params.push(p.id);
  } else if (req.user!.role === 'student') {
    where += ` AND st.user_id = ?`;
    params.push(req.user!.id);
  } else if (!['platform_super_admin', 'school_owner', 'principal'].includes(req.user!.role)) {
    where += ` AND lr.requester_user_id = ?`;
    params.push(req.user!.id);
  }

  const requests = db
    .prepare(
      `SELECT lr.*, u.full_name AS requester_name, st.full_name AS student_name
       FROM leave_requests lr
       JOIN users u ON u.id = lr.requester_user_id
       LEFT JOIN students st ON st.id = lr.student_id
       WHERE ${where}
       ORDER BY lr.created_at DESC`
    )
    .all(...params);
  res.json({ requests });
});

operationsAndPortalRouter.post('/school/leave-requests', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const { studentId, leaveType, startDate, endDate, reason } = req.body ?? {};
  if (!startDate || !endDate || !reason) {
    res.status(400).json({ error: 'startDate, endDate, and reason are required.' });
    return;
  }

  let linkedStudentId: number | null = studentId ? Number(studentId) : null;
  if (req.user!.role === 'parent') {
    if (!linkedStudentId) {
      res.status(400).json({ error: 'Please select a child for the absence request.' });
      return;
    }
    const p = getParentForUser(sid, req.user!.id);
    const owned = db
      .prepare(`SELECT id FROM students WHERE id = ? AND school_id = ? AND parent_id = ?`)
      .get(linkedStudentId, sid, p?.id ?? -1);
    if (!owned) {
      res.status(403).json({ error: 'You can only submit leave requests for your own children.' });
      return;
    }
  } else if (req.user!.role === 'student') {
    const selfStu = db
      .prepare(`SELECT id FROM students WHERE school_id = ? AND user_id = ?`)
      .get(sid, req.user!.id) as { id: number } | undefined;
    linkedStudentId = selfStu?.id ?? null;
  }

  const r = db
    .prepare(
      `INSERT INTO leave_requests (school_id, requester_user_id, student_id, leave_type, start_date, end_date, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(sid, req.user!.id, linkedStudentId, String(leaveType || 'MEDICAL').toUpperCase(), startDate, endDate, String(reason).trim());

  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

operationsAndPortalRouter.patch(
  '/school/leave-requests/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    const { status, reviewNote } = req.body ?? {};
    if (!['APPROVED', 'REJECTED'].includes(String(status))) {
      res.status(400).json({ error: 'Status must be APPROVED or REJECTED.' });
      return;
    }
    const r = db
      .prepare(
        `UPDATE leave_requests SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = datetime('now')
         WHERE id = ? AND school_id = ?`
      )
      .run(status, String(reviewNote || '').trim(), req.user!.id, Number(req.params.id), req.effectiveSchoolId);
    if (r.changes === 0) {
      res.status(404).json({ error: 'Leave request not found.' });
      return;
    }
    res.json({ ok: true });
  }
);

operationsAndPortalRouter.get('/school/disciplinary', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  let where = `dr.school_id = ?`;
  const params: unknown[] = [sid];

  if (req.user!.role === 'parent') {
    const p = getParentForUser(sid, req.user!.id);
    if (!p) {
      res.json({ records: [] });
      return;
    }
    where += ` AND st.parent_id = ?`;
    params.push(p.id);
  } else if (req.user!.role === 'student') {
    where += ` AND st.user_id = ?`;
    params.push(req.user!.id);
  } else if (!['platform_super_admin', 'school_owner', 'principal', 'teacher'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Access denied to disciplinary records.' });
    return;
  }

  const records = db
    .prepare(
      `SELECT dr.*, st.full_name AS student_name, st.student_reg_no, u.full_name AS recorded_by_name
       FROM disciplinary_records dr
       JOIN students st ON st.id = dr.student_id
       LEFT JOIN users u ON u.id = dr.recorded_by
       WHERE ${where}
       ORDER BY dr.incident_date DESC, dr.id DESC`
    )
    .all(...params);
  res.json({ records });
});

operationsAndPortalRouter.post(
  '/school/disciplinary',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_STAFF_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const { studentId, incidentDate, category, severity, description, actionTaken, parentNotified } = req.body ?? {};
    if (!studentId || !incidentDate || !description) {
      res.status(400).json({ error: 'studentId, incidentDate, and description are required.' });
      return;
    }
    const stu = db.prepare(`SELECT id FROM students WHERE id = ? AND school_id = ?`).get(Number(studentId), sid);
    if (!stu) {
      res.status(404).json({ error: 'Student not found in this school.' });
      return;
    }
    const sev = ['LOW', 'MODERATE', 'HIGH'].includes(String(severity || 'LOW').toUpperCase())
      ? String(severity || 'LOW').toUpperCase()
      : 'LOW';
    const r = db
      .prepare(
        `INSERT INTO disciplinary_records (
          school_id, student_id, incident_date, category, severity, description, action_taken, parent_notified, recorded_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        sid,
        Number(studentId),
        incidentDate,
        String(category || 'CONDUCT').trim(),
        sev,
        String(description).trim(),
        String(actionTaken || '').trim(),
        parentNotified ? 1 : 0,
        req.user!.id
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

// ---------------------------------------------------------------------------
// 6. CLASS MERIT RANKINGS & CUMULATIVE ACADEMIC TRANSCRIPT
// ---------------------------------------------------------------------------

operationsAndPortalRouter.get(
  '/school/classes/:id/rankings',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_STAFF_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const classId = Number(req.params.id);
    const term = String(req.query.term || 'Term 1').trim();

    if (req.user!.role === 'teacher') {
      const assigned = db
        .prepare(
          `SELECT id FROM teacher_assignments
           WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND COALESCE(is_active,1) = 1`
        )
        .get(sid, req.user!.id, classId);
      if (!assigned) {
        res.status(403).json({ error: 'Teachers may only view rankings for assigned classes.' });
        return;
      }
    }

    const students = db
      .prepare(`SELECT id, full_name, student_reg_no FROM students WHERE school_id = ? AND class_id = ? AND status = 'ACTIVE'`)
      .all(sid, classId) as Array<{ id: number; full_name: string; student_reg_no: string }>;

    const rows = students.map((st) => {
      const agg = db
        .prepare(
          `SELECT COUNT(*) AS subject_count,
                  COALESCE(SUM(COALESCE(NULLIF(ar.coefficient_snapshot, 0), s.coefficient)), 0) AS total_coef,
                  COALESCE(SUM(ar.total_score * COALESCE(NULLIF(ar.coefficient_snapshot, 0), s.coefficient)), 0) AS total_weighted
           FROM academic_results ar
           JOIN subjects s ON s.id = ar.subject_id
           WHERE ar.school_id = ? AND ar.student_id = ? AND ar.term = ?`
        )
        .get(sid, st.id, term) as { subject_count: number; total_coef: number; total_weighted: number };
      const avg = agg.total_coef > 0 ? Number((agg.total_weighted / agg.total_coef).toFixed(2)) : 0;
      return {
        studentId: st.id,
        fullName: st.full_name,
        studentRegNo: st.student_reg_no,
        subjectCount: agg.subject_count,
        weightedAverage: avg,
        rank: 0,
      };
    });

    rows.sort((a, b) => b.weightedAverage - a.weightedAverage || a.fullName.localeCompare(b.fullName));
    rows.forEach((r, idx) => {
      r.rank = idx + 1;
    });

    res.json({ term, classId, rankings: rows });
  }
);

operationsAndPortalRouter.get('/students/:id/transcript', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const studentId = Number(req.params.id);

  const student = db
    .prepare(
      `SELECT st.*, c.name AS class_name, ay.name AS academic_year_name,
              tt.code AS trade_code, tt.name_en AS trade_name,
              es.code AS stream_code, es.name_en AS stream_name
       FROM students st
       LEFT JOIN classes c ON c.id = st.class_id
       LEFT JOIN academic_years ay ON ay.id = st.academic_year_id
       LEFT JOIN technical_trades tt ON tt.id = COALESCE(st.trade_id, c.trade_id)
       LEFT JOIN education_streams es ON es.id = COALESCE(st.stream_id, c.stream_id)
       WHERE st.id = ? AND st.school_id = ?`
    )
    .get(studentId, sid) as (Record<string, unknown> & { id: number; parent_id: number; user_id: number | null; class_id: number | null }) | undefined;

  if (!student) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  if (req.user!.role === 'parent') {
    const p = getParentForUser(sid, req.user!.id);
    if (!p || p.id !== student.parent_id) {
      res.status(403).json({ error: 'Access denied to this transcript.' });
      return;
    }
  } else if (req.user!.role === 'student') {
    if (student.user_id !== req.user!.id) {
      res.status(403).json({ error: 'Access denied to another student transcript.' });
      return;
    }
  } else if (req.user!.role === 'teacher') {
    const assigned = student.class_id
      ? db
          .prepare(
            `SELECT id FROM teacher_assignments WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND COALESCE(is_active,1) = 1`
          )
          .get(sid, req.user!.id, student.class_id)
      : null;
    if (!assigned) {
      res.status(403).json({ error: 'Access denied to student transcript outside assigned classes.' });
      return;
    }
  } else if (!['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const onlyPublished = req.user!.role === 'parent' || req.user!.role === 'student';
  const results = db
    .prepare(
      `SELECT ar.*, ay.name AS academic_year_name,
              COALESCE(NULLIF(ar.subject_name_snapshot, ''), s.name) AS subject_name,
              s.code AS subject_code,
              COALESCE(NULLIF(ar.coefficient_snapshot, 0), s.coefficient) AS coefficient
       FROM academic_results ar
       JOIN academic_years ay ON ay.id = ar.academic_year_id
       JOIN subjects s ON s.id = ar.subject_id
       WHERE ar.school_id = ? AND ar.student_id = ? ${onlyPublished ? 'AND ar.is_published = 1' : ''}
       ORDER BY ay.start_date ASC, ar.term ASC, subject_name ASC`
    )
    .all(sid, studentId) as Array<Record<string, unknown> & { total_score: number; coefficient: number }>;

  const totalCoefficient = results.reduce((sum, r) => sum + Number(r.coefficient || 0), 0);
  const totalWeighted = results.reduce((sum, r) => sum + Number(r.total_score || 0) * Number(r.coefficient || 0), 0);
  const cumulativeAverage = totalCoefficient > 0 ? Number((totalWeighted / totalCoefficient).toFixed(2)) : 0;

  res.json({
    student,
    cumulativeAverage,
    totalCoefficient,
    results,
  });
});

// ---------------------------------------------------------------------------
// 7. BIDIRECTIONAL INTERNAL MESSAGING
// ---------------------------------------------------------------------------

operationsAndPortalRouter.get('/messages', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  if (!assertModuleEnabled(sid, 'messaging_enabled')) {
    res.json({ messages: [] });
    return;
  }

  const isExecutive = ['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(req.user!.role);
  const messages = db
    .prepare(
      `SELECT pm.*, su.full_name AS sender_name, su.role AS sender_role,
              ru.full_name AS recipient_name, ru.role AS recipient_role
       FROM portal_messages pm
       JOIN users su ON su.id = pm.sender_user_id
       LEFT JOIN users ru ON ru.id = pm.recipient_user_id
       WHERE pm.school_id = ?
         AND (pm.sender_user_id = ? OR pm.recipient_user_id = ? ${isExecutive ? 'OR pm.recipient_user_id IS NULL' : ''})
       ORDER BY pm.created_at DESC
       LIMIT 100`
    )
    .all(sid, req.user!.id, req.user!.id);

  res.json({ messages });
});

operationsAndPortalRouter.get('/messages/contacts', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  if (req.user!.role === 'parent' || req.user!.role === 'student') {
    const contacts = db
      .prepare(
        `SELECT id, full_name, role FROM users
         WHERE school_id = ? AND is_active = 1 AND role NOT IN ('parent', 'student')
         ORDER BY full_name ASC`
      )
      .all(sid);
    res.json({ contacts });
    return;
  }

  const contacts = db
    .prepare(
      `SELECT id, full_name, role FROM users
       WHERE school_id = ? AND is_active = 1 AND id != ?
       ORDER BY role ASC, full_name ASC`
    )
    .all(sid, req.user!.id);
  res.json({ contacts });
});

operationsAndPortalRouter.post('/messages', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  if (!assertModuleEnabled(sid, 'messaging_enabled')) {
    res.status(403).json({ error: 'Messaging module is disabled for this school.' });
    return;
  }

  const { recipientUserId, studentId, subject, body } = req.body ?? {};
  if (!subject || !body) {
    res.status(400).json({ error: 'Subject and message body are required.' });
    return;
  }

  const recId = recipientUserId ? Number(recipientUserId) : null;
  if (recId) {
    const recipient = db
      .prepare(`SELECT id, role FROM users WHERE id = ? AND school_id = ? AND is_active = 1`)
      .get(recId, sid) as { id: number; role: string } | undefined;
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found in this school.' });
      return;
    }
    if ((req.user!.role === 'student' || req.user!.role === 'parent') && (recipient.role === 'parent' || recipient.role === 'student')) {
      res.status(403).json({ error: 'Students and parents may only send direct messages to school staff and administration.' });
      return;
    }
  }

  const stuId = studentId ? Number(studentId) : null;
  if (stuId) {
    const stu = db.prepare(`SELECT id, parent_id, user_id FROM students WHERE id = ? AND school_id = ?`).get(stuId, sid) as
      | { id: number; parent_id: number; user_id: number | null }
      | undefined;
    if (!stu) {
      res.status(404).json({ error: 'Referenced student not found.' });
      return;
    }
    if (req.user!.role === 'parent') {
      const p = getParentForUser(sid, req.user!.id);
      if (!p || p.id !== stu.parent_id) {
        res.status(403).json({ error: 'Access denied to referenced child.' });
        return;
      }
    } else if (req.user!.role === 'student' && stu.user_id !== req.user!.id) {
      res.status(403).json({ error: 'Students may only reference their own record.' });
      return;
    }
  }

  const r = db
    .prepare(
      `INSERT INTO portal_messages (school_id, sender_user_id, recipient_user_id, student_id, subject, body)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(sid, req.user!.id, recId, stuId, String(subject).trim(), String(body).trim());

  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

// ---------------------------------------------------------------------------
// 8. CONFIGURABLE MODULES: LIBRARY, RESOURCES, TRANSPORT & BOARDING
// ---------------------------------------------------------------------------

operationsAndPortalRouter.get('/school/library/books', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  if (!assertModuleEnabled(sid, 'library_enabled')) {
    res.json({ books: [] });
    return;
  }
  const books = db.prepare(`SELECT * FROM library_books WHERE school_id = ? ORDER BY title ASC`).all(sid);
  res.json({ books });
});

operationsAndPortalRouter.post(
  '/school/library/books',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'teacher'),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    if (!assertModuleEnabled(sid, 'library_enabled')) {
      res.status(403).json({ error: 'Library module is disabled for this school.' });
      return;
    }
    const { title, author, isbn, category, copiesTotal, shelfCode } = req.body ?? {};
    if (!title) {
      res.status(400).json({ error: 'Book title is required.' });
      return;
    }
    const copies = Math.max(1, Number(copiesTotal ?? 1));
    const r = db
      .prepare(
        `INSERT INTO library_books (school_id, title, author, isbn, category, copies_total, copies_available, shelf_code)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        sid,
        String(title).trim(),
        String(author || '').trim(),
        String(isbn || '').trim(),
        String(category || 'General').trim(),
        copies,
        copies,
        String(shelfCode || '').trim()
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

operationsAndPortalRouter.get('/school/library/loans', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  if (!assertModuleEnabled(sid, 'library_enabled')) {
    res.json({ loans: [] });
    return;
  }
  const loans = db
    .prepare(
      `SELECT ll.*, lb.title AS book_title, st.full_name AS student_name, st.student_reg_no
       FROM library_loans ll
       JOIN library_books lb ON lb.id = ll.book_id
       LEFT JOIN students st ON st.id = ll.student_id
       WHERE ll.school_id = ?
       ORDER BY ll.borrowed_at DESC`
    )
    .all(sid);
  res.json({ loans });
});

operationsAndPortalRouter.post(
  '/school/library/loans',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'teacher'),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    if (!assertModuleEnabled(sid, 'library_enabled')) {
      res.status(403).json({ error: 'Library module is disabled for this school.' });
      return;
    }
    const { bookId, studentId, dueDate } = req.body ?? {};
    if (!bookId || !studentId || !dueDate) {
      res.status(400).json({ error: 'bookId, studentId, and dueDate are required.' });
      return;
    }
    const book = db
      .prepare(`SELECT id, copies_available FROM library_books WHERE id = ? AND school_id = ?`)
      .get(Number(bookId), sid) as { id: number; copies_available: number } | undefined;
    if (!book || book.copies_available < 1) {
      res.status(400).json({ error: 'Book unavailable or no copies remaining.' });
      return;
    }
    const stu = db.prepare(`SELECT id FROM students WHERE id = ? AND school_id = ?`).get(Number(studentId), sid);
    if (!stu) {
      res.status(404).json({ error: 'Student not found in this school.' });
      return;
    }

    const loanId = db.transaction(() => {
      db.prepare(`UPDATE library_books SET copies_available = copies_available - 1 WHERE id = ?`).run(book.id);
      const ins = db
        .prepare(
          `INSERT INTO library_loans (school_id, book_id, student_id, due_date, status, issued_by)
           VALUES (?, ?, ?, ?, 'BORROWED', ?)`
        )
        .run(sid, book.id, Number(studentId), String(dueDate), req.user!.id);
      return Number(ins.lastInsertRowid);
    })();

    res.status(201).json({ id: loanId });
  }
);

operationsAndPortalRouter.post(
  '/school/library/loans/:id/return',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'teacher'),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const loan = db
      .prepare(`SELECT * FROM library_loans WHERE id = ? AND school_id = ? AND status != 'RETURNED'`)
      .get(Number(req.params.id), sid) as { id: number; book_id: number } | undefined;
    if (!loan) {
      res.status(404).json({ error: 'Active loan not found.' });
      return;
    }
    db.transaction(() => {
      db.prepare(`UPDATE library_loans SET status = 'RETURNED', returned_at = datetime('now') WHERE id = ?`).run(loan.id);
      db.prepare(`UPDATE library_books SET copies_available = MIN(copies_total, copies_available + 1) WHERE id = ?`).run(loan.book_id);
    })();
    res.json({ ok: true });
  }
);

operationsAndPortalRouter.get('/school/resources', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  if (!assertModuleEnabled(sid, 'resources_enabled')) {
    res.json({ resources: [] });
    return;
  }
  const resources = db
    .prepare(
      `SELECT sr.*, c.name AS class_name, s.name AS subject_name
       FROM school_resources sr
       LEFT JOIN classes c ON c.id = sr.class_id
       LEFT JOIN subjects s ON s.id = sr.subject_id
       WHERE sr.school_id = ?
       ORDER BY sr.created_at DESC`
    )
    .all(sid);
  res.json({ resources });
});

operationsAndPortalRouter.post(
  '/school/resources',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_STAFF_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    if (!assertModuleEnabled(sid, 'resources_enabled')) {
      res.status(403).json({ error: 'Learning resources module is disabled for this school.' });
      return;
    }
    const { classId, subjectId, title, resourceType, urlOrRef, description, isPublic } = req.body ?? {};
    if (!title || !urlOrRef) {
      res.status(400).json({ error: 'Resource title and urlOrRef are required.' });
      return;
    }
    const r = db
      .prepare(
        `INSERT INTO school_resources (school_id, class_id, subject_id, title, resource_type, url_or_ref, description, is_public, uploaded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        sid,
        classId ? Number(classId) : null,
        subjectId ? Number(subjectId) : null,
        String(title).trim(),
        String(resourceType || 'STUDY_GUIDE').toUpperCase(),
        String(urlOrRef).trim(),
        String(description || '').trim(),
        isPublic ? 1 : 0,
        req.user!.id
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

operationsAndPortalRouter.get('/school/transport/routes', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  if (!assertModuleEnabled(sid, 'transport_enabled')) {
    res.json({ routes: [], allocations: [] });
    return;
  }
  const routes = db.prepare(`SELECT * FROM transport_routes WHERE school_id = ? ORDER BY route_name ASC`).all(sid);
  const allocations = db
    .prepare(
      `SELECT ta.*, tr.route_name, st.full_name AS student_name, st.student_reg_no
       FROM transport_allocations ta
       JOIN transport_routes tr ON tr.id = ta.route_id
       JOIN students st ON st.id = ta.student_id
       WHERE ta.school_id = ?
       ORDER BY tr.route_name ASC, st.full_name ASC`
    )
    .all(sid);
  res.json({ routes, allocations });
});

operationsAndPortalRouter.post(
  '/school/transport/routes',
  authenticate,
  requireSchoolContext,
  requireRoles(...EXEC_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    if (!assertModuleEnabled(sid, 'transport_enabled')) {
      res.status(403).json({ error: 'Transport module is disabled for this school.' });
      return;
    }
    const { routeName, driverName, driverPhone, vehiclePlate, annualFee, stopsSummary } = req.body ?? {};
    if (!routeName) {
      res.status(400).json({ error: 'Route name is required.' });
      return;
    }
    const r = db
      .prepare(
        `INSERT INTO transport_routes (school_id, route_name, driver_name, driver_phone, vehicle_plate, annual_fee, stops_summary)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        sid,
        String(routeName).trim(),
        String(driverName || '').trim(),
        String(driverPhone || '').trim(),
        String(vehiclePlate || '').trim(),
        Number(annualFee ?? 0),
        String(stopsSummary || '').trim()
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

operationsAndPortalRouter.post(
  '/school/transport/allocations',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    if (!assertModuleEnabled(sid, 'transport_enabled')) {
      res.status(403).json({ error: 'Transport module is disabled for this school.' });
      return;
    }
    const { routeId, studentId, pickupStop } = req.body ?? {};
    if (!routeId || !studentId) {
      res.status(400).json({ error: 'routeId and studentId are required.' });
      return;
    }
    const route = db.prepare(`SELECT id FROM transport_routes WHERE id = ? AND school_id = ?`).get(Number(routeId), sid);
    const stu = db.prepare(`SELECT id FROM students WHERE id = ? AND school_id = ?`).get(Number(studentId), sid);
    if (!route || !stu) {
      res.status(404).json({ error: 'Route or student not found in this school.' });
      return;
    }
    db.prepare(
      `INSERT INTO transport_allocations (school_id, route_id, student_id, pickup_stop, status)
       VALUES (?, ?, ?, ?, 'ACTIVE')
       ON CONFLICT(school_id, student_id) DO UPDATE SET
         route_id = excluded.route_id,
         pickup_stop = excluded.pickup_stop,
         status = 'ACTIVE'`
    ).run(sid, Number(routeId), Number(studentId), String(pickupStop || '').trim());
    res.status(201).json({ ok: true });
  }
);

operationsAndPortalRouter.get('/school/boarding/allocations', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  if (!assertModuleEnabled(sid, 'boarding_enabled')) {
    res.json({ allocations: [] });
    return;
  }
  const allocations = db
    .prepare(
      `SELECT ba.*, st.full_name AS student_name, st.student_reg_no
       FROM boarding_allocations ba
       JOIN students st ON st.id = ba.student_id
       WHERE ba.school_id = ?
       ORDER BY ba.dormitory_name ASC, ba.room_number ASC`
    )
    .all(sid);
  res.json({ allocations });
});

operationsAndPortalRouter.post(
  '/school/boarding/allocations',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    if (!assertModuleEnabled(sid, 'boarding_enabled')) {
      res.status(403).json({ error: 'Boarding / hostel module is disabled for this school.' });
      return;
    }
    const { studentId, dormitoryName, roomNumber, bedNumber } = req.body ?? {};
    if (!studentId || !dormitoryName || !roomNumber) {
      res.status(400).json({ error: 'studentId, dormitoryName, and roomNumber are required.' });
      return;
    }
    const stu = db.prepare(`SELECT id FROM students WHERE id = ? AND school_id = ?`).get(Number(studentId), sid);
    if (!stu) {
      res.status(404).json({ error: 'Student not found in this school.' });
      return;
    }
    db.prepare(
      `INSERT INTO boarding_allocations (school_id, student_id, dormitory_name, room_number, bed_number, status)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE')
       ON CONFLICT(school_id, student_id) DO UPDATE SET
         dormitory_name = excluded.dormitory_name,
         room_number = excluded.room_number,
         bed_number = excluded.bed_number,
         status = 'ACTIVE'`
    ).run(sid, Number(studentId), String(dormitoryName).trim(), String(roomNumber).trim(), String(bedNumber || '').trim());
    res.status(201).json({ ok: true });
  }
);
