import { Router } from 'express';
import { db, logAudit } from '../db.ts';
import { authenticate, hashPassword, requireRoles, requireSchoolContext } from '../security.ts';
import { assertTenantQuota, SaasLimitError } from '../services/saasService.ts';

export const teacherPortalRouter = Router();

const SCHOOL_ADMIN_ROLES = ['platform_super_admin', 'school_owner', 'principal'] as const;
const TEACHER_OR_ADMIN_ROLES = ['teacher', 'platform_super_admin', 'school_owner', 'principal'] as const;

const VALID_ASSESSMENT_TYPES = new Set([
  'CONTINUOUS_ASSESSMENT',
  'CLASS_TEST',
  'ASSIGNMENT',
  'PRACTICAL',
  'EXAM',
  'TERM_COMPOSITE',
]);

function gradeFromPct(pct: number): string {
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B';
  if (pct >= 60) return 'C';
  if (pct >= 50) return 'D';
  return 'F';
}

function generateUniqueTeacherCode(schoolId: number): string {
  const year = new Date().getFullYear();
  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE school_id = ? AND role = 'teacher'`)
    .get(schoolId) as { cnt: number };
  let seq = (countRow?.cnt || 0) + 1;
  while (true) {
    const candidate = `TCH-${year}-${String(seq).padStart(3, '0')}`;
    const clash = db
      .prepare(`SELECT id FROM staff_profiles WHERE school_id = ? AND staff_code = ?`)
      .get(schoolId, candidate);
    if (!clash) return candidate;
    seq += 1;
  }
}

function handleQuotaError(res: { status: (code: number) => { json: (body: unknown) => void } }, err: unknown): boolean {
  if (err instanceof SaasLimitError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return true;
  }
  return false;
}

// ============================================================================
// A. SCHOOL ADMINISTRATOR — TEACHER MANAGEMENT & PROVISIONING
// ============================================================================

teacherPortalRouter.get(
  '/school/teachers',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCHOOL_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;

    const teachers = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone, u.language, u.is_active, u.created_at,
                sp.department_id, d.name_en AS department_name,
                sp.staff_code, sp.job_title, sp.qualifications, sp.specialization,
                sp.employment_type, sp.employment_status, sp.hire_date
         FROM users u
         LEFT JOIN staff_profiles sp ON sp.user_id = u.id
         LEFT JOIN departments d ON d.id = sp.department_id
         WHERE u.school_id = ? AND u.role = 'teacher'
         ORDER BY u.is_active DESC, u.full_name ASC`
      )
      .all(sid) as Array<Record<string, unknown>>;

    const assignments = db
      .prepare(
        `SELECT ta.*, c.name AS class_name, c.section AS class_section,
                s.name AS subject_name, s.code AS subject_code,
                ay.name AS academic_year_name,
                tt.code AS trade_code, tt.name_en AS trade_name,
                es.code AS stream_code, es.name_en AS stream_name,
                (SELECT COUNT(*) FROM students st WHERE st.school_id = ta.school_id AND st.class_id = ta.class_id AND st.status = 'ACTIVE') AS class_student_count
         FROM teacher_assignments ta
         JOIN classes c ON c.id = ta.class_id
         JOIN subjects s ON s.id = ta.subject_id
         JOIN academic_years ay ON ay.id = ta.academic_year_id
         LEFT JOIN technical_trades tt ON tt.id = ta.trade_id
         LEFT JOIN education_streams es ON es.id = ta.stream_id
         WHERE ta.school_id = ? AND COALESCE(ta.is_active, 1) = 1
         ORDER BY ay.is_current DESC, c.level_order ASC, s.name ASC`
      )
      .all(sid) as Array<Record<string, unknown>>;

    const marksSummaryRows = db
      .prepare(
        `SELECT recorded_by AS teacher_user_id,
                SUM(CASE WHEN COALESCE(submission_status, 'DRAFT') = 'DRAFT' THEN 1 ELSE 0 END) AS draft_count,
                SUM(CASE WHEN submission_status = 'SUBMITTED' THEN 1 ELSE 0 END) AS submitted_count,
                SUM(CASE WHEN submission_status = 'APPROVED' THEN 1 ELSE 0 END) AS approved_count,
                SUM(CASE WHEN submission_status = 'RETURNED_FOR_CORRECTION' THEN 1 ELSE 0 END) AS returned_count,
                SUM(CASE WHEN submission_status = 'PUBLISHED' OR is_published = 1 THEN 1 ELSE 0 END) AS published_count,
                COUNT(*) AS total_entries
         FROM academic_results
         WHERE school_id = ?
         GROUP BY recorded_by`
      )
      .all(sid) as Array<Record<string, unknown>>;

    const marksByTeacher = new Map<number, Record<string, unknown>>();
    for (const r of marksSummaryRows) {
      marksByTeacher.set(Number(r.teacher_user_id), r);
    }

    const enriched = teachers.map((t) => {
      const tid = Number(t.id);
      const tAssignments = assignments.filter((a) => Number(a.teacher_user_id) === tid);
      const distinctClasses = new Set(tAssignments.map((a) => Number(a.class_id)));
      const distinctSubjects = new Set(tAssignments.map((a) => Number(a.subject_id)));
      const m = marksByTeacher.get(tid);

      return {
        ...t,
        teacher_id_number: String(t.staff_code || ''),
        assignments: tAssignments,
        workload: {
          assignedClasses: distinctClasses.size,
          assignedSubjects: distinctSubjects.size,
          assignmentPairs: tAssignments.length,
          expectedStudents: tAssignments.reduce((acc, a) => acc + Number(a.class_student_count || 0), 0),
          draftCount: Number(m?.draft_count || 0),
          submittedCount: Number(m?.submitted_count || 0),
          approvedCount: Number(m?.approved_count || 0),
          returnedCount: Number(m?.returned_count || 0),
          publishedCount: Number(m?.published_count || 0),
          totalEntries: Number(m?.total_entries || 0),
        },
      };
    });

    res.json({ teachers: enriched, assignments });
  }
);

teacherPortalRouter.post(
  '/school/teachers',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCHOOL_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    try {
      assertTenantQuota(sid, { kind: 'mutation' });
      assertTenantQuota(sid, { kind: 'staff' });
    } catch (err) {
      if (handleQuotaError(res, err)) return;
      throw err;
    }

    const {
      fullName,
      email,
      phone,
      password,
      language,
      teacherIdNumber,
      departmentId,
      jobTitle,
      qualifications,
      specialization,
      employmentType,
      hireDate,
      assignments,
    } = req.body ?? {};

    if (!fullName || !email || !password || String(password).length < 8) {
      res.status(400).json({ error: 'Teacher full name, email, and password (minimum 8 characters) are required.' });
      return;
    }

    const cleanEmail = String(email).trim().toLowerCase();
    if (db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail)) {
      res.status(409).json({ error: 'A user with this email address already exists.' });
      return;
    }

    const cleanStaffCode = String(teacherIdNumber || '').trim() || generateUniqueTeacherCode(sid);
    if (
      db
        .prepare(`SELECT id FROM staff_profiles WHERE school_id = ? AND staff_code = ?`)
        .get(sid, cleanStaffCode)
    ) {
      res.status(409).json({ error: `Teacher ID number "${cleanStaffCode}" is already assigned in this school.` });
      return;
    }

    const created = db.transaction(() => {
      const userInsert = db
        .prepare(
          `INSERT INTO users (school_id, full_name, email, phone, password_hash, role, language, is_active)
           VALUES (?, ?, ?, ?, ?, 'teacher', ?, 1)`
        )
        .run(
          sid,
          String(fullName).trim(),
          cleanEmail,
          String(phone || '').trim(),
          hashPassword(String(password)),
          language === 'fr' ? 'fr' : 'en'
        );
      const teacherUserId = Number(userInsert.lastInsertRowid);

      db.prepare(
        `INSERT INTO staff_profiles (
          school_id, user_id, department_id, staff_code, job_title, qualifications, specialization,
          employment_type, employment_status, hire_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
      ).run(
        sid,
        teacherUserId,
        departmentId ? Number(departmentId) : null,
        cleanStaffCode,
        String(jobTitle || 'Subject Teacher').trim(),
        String(qualifications || '').trim(),
        String(specialization || '').trim(),
        String(employmentType || 'FULL_TIME').toUpperCase(),
        String(hireDate || new Date().toISOString().slice(0, 10)).trim()
      );

      let assignedCount = 0;
      if (Array.isArray(assignments)) {
        const insAssign = db.prepare(
          `INSERT OR IGNORE INTO teacher_assignments (
            school_id, teacher_user_id, class_id, subject_id, academic_year_id, trade_id, stream_id, term, marks_deadline, notes, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        );
        for (const a of assignments) {
          const cid = Number(a?.classId);
          const subId = Number(a?.subjectId);
          const ayId = Number(a?.academicYearId);
          if (!cid || !subId || !ayId) continue;

          const cls = db
            .prepare(`SELECT id, trade_id, stream_id FROM classes WHERE id = ? AND school_id = ?`)
            .get(cid, sid) as { id: number; trade_id: number | null; stream_id: number | null } | undefined;
          const subj = db.prepare(`SELECT id FROM subjects WHERE id = ? AND school_id = ?`).get(subId, sid);
          const ay = db.prepare(`SELECT id FROM academic_years WHERE id = ? AND school_id = ?`).get(ayId, sid);
          if (!cls || !subj || !ay) continue;

          const r = insAssign.run(
            sid,
            teacherUserId,
            cid,
            subId,
            ayId,
            a?.tradeId ? Number(a.tradeId) : cls.trade_id,
            a?.streamId ? Number(a.streamId) : cls.stream_id,
            String(a?.term || 'ALL').trim(),
            String(a?.marksDeadline || '').trim(),
            String(a?.notes || '').trim()
          );
          if (r.changes > 0) assignedCount += 1;
        }
      }

      return { teacherUserId, teacherIdNumber: cleanStaffCode, assignedCount };
    })();

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'teacher_user',
      entityId: created.teacherUserId,
      action: 'TEACHER_PROVISIONED',
      details: {
        email: cleanEmail,
        teacherIdNumber: created.teacherIdNumber,
        assignedCount: created.assignedCount,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({
      id: created.teacherUserId,
      teacherIdNumber: created.teacherIdNumber,
      assignedCount: created.assignedCount,
    });
  }
);

teacherPortalRouter.patch(
  '/school/teachers/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCHOOL_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    try {
      assertTenantQuota(sid, { kind: 'mutation' });
    } catch (err) {
      if (handleQuotaError(res, err)) return;
      throw err;
    }

    const teacherUserId = Number(req.params.id);
    const existing = db
      .prepare(`SELECT id, email, is_active FROM users WHERE id = ? AND school_id = ? AND role = 'teacher'`)
      .get(teacherUserId, sid) as { id: number; email: string; is_active: number } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Teacher account not found in this school.' });
      return;
    }

    const {
      fullName,
      email,
      phone,
      language,
      teacherIdNumber,
      departmentId,
      jobTitle,
      qualifications,
      specialization,
      employmentType,
      hireDate,
      status,
    } = req.body ?? {};

    let nextEmail = existing.email;
    if (email !== undefined && String(email).trim()) {
      const candidate = String(email).trim().toLowerCase();
      const clash = db.prepare(`SELECT id FROM users WHERE email = ? AND id != ?`).get(candidate, teacherUserId);
      if (clash) {
        res.status(409).json({ error: 'Another user already uses that email address.' });
        return;
      }
      nextEmail = candidate;
    }

    let nextStaffCode: string | undefined;
    if (teacherIdNumber !== undefined) {
      const candidateCode = String(teacherIdNumber).trim();
      if (!candidateCode) {
        res.status(400).json({ error: 'Teacher ID number cannot be blank.' });
        return;
      }
      const codeClash = db
        .prepare(`SELECT user_id FROM staff_profiles WHERE school_id = ? AND staff_code = ? AND user_id != ?`)
        .get(sid, candidateCode, teacherUserId);
      if (codeClash) {
        res.status(409).json({ error: `Teacher ID number "${candidateCode}" is already assigned.` });
        return;
      }
      nextStaffCode = candidateCode;
    }

    const normalizedStatus = status !== undefined ? String(status).toUpperCase() : undefined;
    if (normalizedStatus && !['ACTIVE', 'SUSPENDED', 'INACTIVE', 'ON_LEAVE'].includes(normalizedStatus)) {
      res.status(400).json({ error: 'Status must be ACTIVE, SUSPENDED, INACTIVE, or ON_LEAVE.' });
      return;
    }

    const nextActiveFlag =
      normalizedStatus === 'SUSPENDED' || normalizedStatus === 'INACTIVE'
        ? 0
        : normalizedStatus === 'ACTIVE'
          ? 1
          : null;

    if (nextActiveFlag === 1 && existing.is_active === 0) {
      try {
        assertTenantQuota(sid, { kind: 'staff' });
      } catch (err) {
        if (handleQuotaError(res, err)) return;
        throw err;
      }
    }

    db.transaction(() => {
      db.prepare(
        `UPDATE users SET
          full_name = COALESCE(?, full_name),
          email = ?,
          phone = COALESCE(?, phone),
          language = COALESCE(?, language),
          is_active = COALESCE(?, is_active)
         WHERE id = ? AND school_id = ?`
      ).run(
        fullName !== undefined ? String(fullName).trim() : null,
        nextEmail,
        phone !== undefined ? String(phone).trim() : null,
        language === 'fr' ? 'fr' : language === 'en' ? 'en' : null,
        nextActiveFlag,
        teacherUserId,
        sid
      );

      db.prepare(
        `INSERT INTO staff_profiles (school_id, user_id, staff_code)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO NOTHING`
      ).run(sid, teacherUserId, nextStaffCode || generateUniqueTeacherCode(sid));

      db.prepare(
        `UPDATE staff_profiles SET
          department_id = CASE WHEN ? THEN ? ELSE department_id END,
          staff_code = COALESCE(?, staff_code),
          job_title = COALESCE(?, job_title),
          qualifications = COALESCE(?, qualifications),
          specialization = COALESCE(?, specialization),
          employment_type = COALESCE(?, employment_type),
          employment_status = COALESCE(?, employment_status),
          hire_date = COALESCE(?, hire_date),
          updated_at = datetime('now')
         WHERE user_id = ? AND school_id = ?`
      ).run(
        departmentId !== undefined ? 1 : 0,
        departmentId ? Number(departmentId) : null,
        nextStaffCode ?? null,
        jobTitle !== undefined ? String(jobTitle).trim() : null,
        qualifications !== undefined ? String(qualifications).trim() : null,
        specialization !== undefined ? String(specialization).trim() : null,
        employmentType !== undefined ? String(employmentType).toUpperCase() : null,
        normalizedStatus ?? null,
        hireDate !== undefined ? String(hireDate).trim() : null,
        teacherUserId,
        sid
      );

      if (nextActiveFlag === 0) {
        db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(teacherUserId);
      }
    })();

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'teacher_user',
      entityId: teacherUserId,
      action: normalizedStatus ? `TEACHER_STATUS_${normalizedStatus}` : 'TEACHER_UPDATED',
      details: { email: nextEmail, teacherIdNumber: nextStaffCode },
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  }
);

teacherPortalRouter.post(
  '/school/teachers/:id/reset-password',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCHOOL_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    try {
      assertTenantQuota(sid, { kind: 'mutation' });
    } catch (err) {
      if (handleQuotaError(res, err)) return;
      throw err;
    }

    const teacherUserId = Number(req.params.id);
    const { newPassword } = req.body ?? {};
    if (!newPassword || String(newPassword).length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }

    const existing = db
      .prepare(`SELECT id, email FROM users WHERE id = ? AND school_id = ? AND role = 'teacher'`)
      .get(teacherUserId, sid) as { id: number; email: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Teacher account not found in this school.' });
      return;
    }

    db.transaction(() => {
      db.prepare(`UPDATE users SET password_hash = ? WHERE id = ? AND school_id = ?`).run(
        hashPassword(String(newPassword)),
        teacherUserId,
        sid
      );
      db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(teacherUserId);
    })();

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'teacher_user',
      entityId: teacherUserId,
      action: 'TEACHER_PASSWORD_RESET_BY_ADMIN',
      details: { email: existing.email },
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  }
);

teacherPortalRouter.put(
  '/school/teachers/:id/assignments',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCHOOL_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    try {
      assertTenantQuota(sid, { kind: 'mutation' });
    } catch (err) {
      if (handleQuotaError(res, err)) return;
      throw err;
    }

    const teacherUserId = Number(req.params.id);
    const teacher = db
      .prepare(`SELECT id FROM users WHERE id = ? AND school_id = ? AND role = 'teacher'`)
      .get(teacherUserId, sid);
    if (!teacher) {
      res.status(404).json({ error: 'Teacher account not found in this school.' });
      return;
    }

    const { assignments, replaceAll } = req.body ?? {};
    if (!Array.isArray(assignments)) {
      res.status(400).json({ error: 'assignments array is required.' });
      return;
    }

    const result = db.transaction(() => {
      if (replaceAll !== false) {
        db.prepare(`DELETE FROM teacher_assignments WHERE school_id = ? AND teacher_user_id = ?`).run(sid, teacherUserId);
      }

      const stmt = db.prepare(
        `INSERT INTO teacher_assignments (
          school_id, teacher_user_id, class_id, subject_id, academic_year_id,
          trade_id, stream_id, term, marks_deadline, notes, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        ON CONFLICT(school_id, teacher_user_id, class_id, subject_id, academic_year_id) DO UPDATE SET
          trade_id = excluded.trade_id,
          stream_id = excluded.stream_id,
          term = excluded.term,
          marks_deadline = excluded.marks_deadline,
          notes = excluded.notes,
          is_active = 1`
      );

      let saved = 0;
      for (const a of assignments) {
        const cid = Number(a?.classId);
        const subId = Number(a?.subjectId);
        const ayId = Number(a?.academicYearId);
        if (!cid || !subId || !ayId) continue;

        const cls = db
          .prepare(`SELECT id, trade_id, stream_id FROM classes WHERE id = ? AND school_id = ?`)
          .get(cid, sid) as { id: number; trade_id: number | null; stream_id: number | null } | undefined;
        const subj = db.prepare(`SELECT id FROM subjects WHERE id = ? AND school_id = ?`).get(subId, sid);
        const ay = db.prepare(`SELECT id FROM academic_years WHERE id = ? AND school_id = ?`).get(ayId, sid);
        if (!cls || !subj || !ay) {
          throw new Error('One or more classes, subjects, or academic years do not belong to this school.');
        }

        stmt.run(
          sid,
          teacherUserId,
          cid,
          subId,
          ayId,
          a?.tradeId ? Number(a.tradeId) : cls.trade_id,
          a?.streamId ? Number(a.streamId) : cls.stream_id,
          String(a?.term || 'ALL').trim(),
          String(a?.marksDeadline || '').trim(),
          String(a?.notes || '').trim()
        );
        saved += 1;
      }
      return saved;
    })();

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'teacher_assignments',
      entityId: teacherUserId,
      action: 'TEACHER_ASSIGNMENTS_UPDATED',
      details: { count: result },
      ipAddress: req.ip,
    });

    res.json({ ok: true, saved: result });
  }
);

teacherPortalRouter.get(
  '/school/marks-submissions',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCHOOL_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const classId = req.query.classId ? Number(req.query.classId) : null;
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const teacherUserId = req.query.teacherUserId ? Number(req.query.teacherUserId) : null;
    const term = req.query.term ? String(req.query.term).trim() : null;
    const status = req.query.status ? String(req.query.status).trim().toUpperCase() : null;

    let where = `ar.school_id = ?`;
    const params: unknown[] = [sid];
    if (classId) {
      where += ` AND ar.class_id = ?`;
      params.push(classId);
    }
    if (subjectId) {
      where += ` AND ar.subject_id = ?`;
      params.push(subjectId);
    }
    if (teacherUserId) {
      where += ` AND ar.recorded_by = ?`;
      params.push(teacherUserId);
    }
    if (term) {
      where += ` AND ar.term = ?`;
      params.push(term);
    }
    if (status) {
      where += ` AND COALESCE(ar.submission_status, CASE WHEN ar.is_published = 1 THEN 'PUBLISHED' ELSE 'DRAFT' END) = ?`;
      params.push(status);
    }

    const entries = db
      .prepare(
        `SELECT ar.*, st.full_name AS student_name, st.student_reg_no,
                c.name AS class_name, s.name AS subject_name, s.code AS subject_code,
                ay.name AS academic_year_name,
                u.full_name AS teacher_name,
                rev.full_name AS reviewer_name
         FROM academic_results ar
         JOIN students st ON st.id = ar.student_id
         JOIN classes c ON c.id = ar.class_id
         JOIN subjects s ON s.id = ar.subject_id
         JOIN academic_years ay ON ay.id = ar.academic_year_id
         LEFT JOIN users u ON u.id = ar.recorded_by
         LEFT JOIN users rev ON rev.id = ar.reviewed_by
         WHERE ${where}
         ORDER BY ar.updated_at DESC, ar.id DESC
         LIMIT 250`
      )
      .all(...params);

    const progress = db
      .prepare(
        `SELECT ta.teacher_user_id, u.full_name AS teacher_name, sp.staff_code AS teacher_id_number,
                ta.class_id, c.name AS class_name,
                ta.subject_id, s.name AS subject_name, s.code AS subject_code,
                ta.academic_year_id, ay.name AS academic_year_name,
                ta.term AS assigned_term, ta.marks_deadline,
                (SELECT COUNT(*) FROM students st WHERE st.school_id = ta.school_id AND st.class_id = ta.class_id AND st.status = 'ACTIVE') AS class_students,
                (SELECT COUNT(*) FROM academic_results ar WHERE ar.school_id = ta.school_id AND ar.class_id = ta.class_id AND ar.subject_id = ta.subject_id AND ar.academic_year_id = ta.academic_year_id) AS entered_count,
                (SELECT COUNT(*) FROM academic_results ar WHERE ar.school_id = ta.school_id AND ar.class_id = ta.class_id AND ar.subject_id = ta.subject_id AND ar.academic_year_id = ta.academic_year_id AND ar.submission_status = 'SUBMITTED') AS submitted_count,
                (SELECT COUNT(*) FROM academic_results ar WHERE ar.school_id = ta.school_id AND ar.class_id = ta.class_id AND ar.subject_id = ta.subject_id AND ar.academic_year_id = ta.academic_year_id AND ar.submission_status = 'APPROVED') AS approved_count,
                (SELECT COUNT(*) FROM academic_results ar WHERE ar.school_id = ta.school_id AND ar.class_id = ta.class_id AND ar.subject_id = ta.subject_id AND ar.academic_year_id = ta.academic_year_id AND ar.submission_status = 'RETURNED_FOR_CORRECTION') AS returned_count,
                (SELECT COUNT(*) FROM academic_results ar WHERE ar.school_id = ta.school_id AND ar.class_id = ta.class_id AND ar.subject_id = ta.subject_id AND ar.academic_year_id = ta.academic_year_id AND (ar.submission_status = 'PUBLISHED' OR ar.is_published = 1)) AS published_count
         FROM teacher_assignments ta
         JOIN users u ON u.id = ta.teacher_user_id
         LEFT JOIN staff_profiles sp ON sp.user_id = u.id
         JOIN classes c ON c.id = ta.class_id
         JOIN subjects s ON s.id = ta.subject_id
         JOIN academic_years ay ON ay.id = ta.academic_year_id
         WHERE ta.school_id = ? AND COALESCE(ta.is_active, 1) = 1
         ORDER BY c.level_order ASC, s.name ASC`
      )
      .all(sid);

    const logs = db
      .prepare(
        `SELECT msl.*, tu.full_name AS teacher_name, au.full_name AS actor_name,
                c.name AS class_name, s.name AS subject_name, ay.name AS academic_year_name
         FROM marks_submission_logs msl
         LEFT JOIN users tu ON tu.id = msl.teacher_user_id
         LEFT JOIN users au ON au.id = msl.actor_user_id
         LEFT JOIN classes c ON c.id = msl.class_id
         LEFT JOIN subjects s ON s.id = msl.subject_id
         LEFT JOIN academic_years ay ON ay.id = msl.academic_year_id
         WHERE msl.school_id = ?
         ORDER BY msl.created_at DESC, msl.id DESC
         LIMIT 60`
      )
      .all(sid);

    res.json({ entries, progress, logs });
  }
);

teacherPortalRouter.post(
  '/school/marks-submissions/review',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCHOOL_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    try {
      assertTenantQuota(sid, { kind: 'mutation' });
    } catch (err) {
      if (handleQuotaError(res, err)) return;
      throw err;
    }

    const { action, resultIds, classId, subjectId, academicYearId, term, note } = req.body ?? {};
    const validActions = ['APPROVE', 'RETURN_FOR_CORRECTION', 'PUBLISH'] as const;
    if (!validActions.includes(action)) {
      res.status(400).json({ error: 'action must be APPROVE, RETURN_FOR_CORRECTION, or PUBLISH.' });
      return;
    }
    if (action === 'RETURN_FOR_CORRECTION' && !String(note || '').trim()) {
      res.status(400).json({ error: 'A correction note is required when returning marks to a teacher.' });
      return;
    }

    const targetStatus =
      action === 'APPROVE'
        ? 'APPROVED'
        : action === 'PUBLISH'
          ? 'PUBLISHED'
          : 'RETURNED_FOR_CORRECTION';
    const nextPublished = action === 'PUBLISH' ? 1 : 0;
    const cleanNote = String(note || '').trim();

    let updatedRows = 0;
    let firstMeta: { teacher_user_id: number; academic_year_id: number; class_id: number; subject_id: number; term: string } | undefined;

    db.transaction(() => {
      if (Array.isArray(resultIds) && resultIds.length > 0) {
        const cleanIds = resultIds.map(Number).filter((n) => Number.isFinite(n) && n > 0);
        if (cleanIds.length === 0) return;
        const placeholders = cleanIds.map(() => '?').join(',');
        firstMeta = db
          .prepare(
            `SELECT recorded_by AS teacher_user_id, academic_year_id, class_id, subject_id, term
             FROM academic_results WHERE school_id = ? AND id IN (${placeholders}) LIMIT 1`
          )
          .get(sid, ...cleanIds) as typeof firstMeta;

        const r = db
          .prepare(
            `UPDATE academic_results SET
              submission_status = ?,
              is_published = ?,
              reviewed_by = ?,
              reviewed_at = datetime('now'),
              review_note = ?,
              updated_at = datetime('now')
             WHERE school_id = ? AND id IN (${placeholders})`
          )
          .run(targetStatus, nextPublished, req.user!.id, cleanNote, sid, ...cleanIds);
        updatedRows = r.changes;

        if (firstMeta) {
          db.prepare(
            `UPDATE student_assessments SET
              submission_status = ?,
              reviewed_by = ?,
              reviewed_at = datetime('now'),
              review_note = ?,
              updated_at = datetime('now')
             WHERE school_id = ? AND class_id = ? AND subject_id = ? AND academic_year_id = ? AND term = ?`
          ).run(
            targetStatus,
            req.user!.id,
            cleanNote,
            sid,
            firstMeta.class_id,
            firstMeta.subject_id,
            firstMeta.academic_year_id,
            firstMeta.term
          );
        }
      } else if (classId && subjectId && term) {
        let where = `school_id = ? AND class_id = ? AND subject_id = ? AND term = ?`;
        const params: unknown[] = [sid, Number(classId), Number(subjectId), String(term).trim()];
        if (academicYearId) {
          where += ` AND academic_year_id = ?`;
          params.push(Number(academicYearId));
        }

        firstMeta = db
          .prepare(
            `SELECT recorded_by AS teacher_user_id, academic_year_id, class_id, subject_id, term
             FROM academic_results WHERE ${where} LIMIT 1`
          )
          .get(...params) as typeof firstMeta;

        const r = db
          .prepare(
            `UPDATE academic_results SET
              submission_status = ?,
              is_published = ?,
              reviewed_by = ?,
              reviewed_at = datetime('now'),
              review_note = ?,
              updated_at = datetime('now')
             WHERE ${where}`
          )
          .run(targetStatus, nextPublished, req.user!.id, cleanNote, ...params);
        updatedRows = r.changes;

        db.prepare(
          `UPDATE student_assessments SET
            submission_status = ?,
            reviewed_by = ?,
            reviewed_at = datetime('now'),
            review_note = ?,
            updated_at = datetime('now')
           WHERE ${where}`
        ).run(targetStatus, req.user!.id, cleanNote, ...params);
      }

      if (updatedRows > 0 && firstMeta) {
        db.prepare(
          `INSERT INTO marks_submission_logs (
            school_id, teacher_user_id, academic_year_id, class_id, subject_id, term,
            action, entries_count, status_snapshot, note, actor_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          sid,
          firstMeta.teacher_user_id,
          firstMeta.academic_year_id,
          firstMeta.class_id,
          firstMeta.subject_id,
          firstMeta.term,
          action === 'APPROVE' ? 'APPROVED' : action === 'PUBLISH' ? 'PUBLISHED' : 'RETURNED_FOR_CORRECTION',
          updatedRows,
          targetStatus,
          cleanNote,
          req.user!.id
        );
      }
    })();

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'academic_results_review',
      entityId: classId ? `${classId}:${subjectId}:${term}` : 'batch',
      action: `MARKS_${targetStatus}`,
      details: { updatedRows, note: cleanNote },
      ipAddress: req.ip,
    });

    res.json({ ok: true, updated: updatedRows, status: targetStatus });
  }
);

// ============================================================================
// B. DEDICATED TEACHER DASHBOARD & MARKS ENTRY WORKFLOW
// ============================================================================

teacherPortalRouter.get(
  '/teacher/dashboard',
  authenticate,
  requireSchoolContext,
  requireRoles(...TEACHER_OR_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const teacherUserId =
      req.user!.role === 'teacher'
        ? req.user!.id
        : Number(req.query.teacherUserId || req.user!.id);

    const profile = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.language, u.is_active, u.created_at,
                sp.staff_code, sp.job_title, sp.qualifications, sp.specialization,
                sp.employment_type, sp.employment_status, sp.hire_date,
                d.name_en AS department_name, d.name_fr AS department_name_fr
         FROM users u
         LEFT JOIN staff_profiles sp ON sp.user_id = u.id
         LEFT JOIN departments d ON d.id = sp.department_id
         WHERE u.id = ? AND u.school_id = ?`
      )
      .get(teacherUserId, sid) as Record<string, unknown> | undefined;

    if (!profile) {
      res.status(404).json({ error: 'Teacher profile not found.' });
      return;
    }

    const assignments = db
      .prepare(
        `SELECT ta.*, c.name AS class_name, c.section AS class_section, c.education_system, c.pathway_type,
                s.name AS subject_name, s.code AS subject_code, s.coefficient,
                ay.name AS academic_year_name, ay.is_current AS is_current_year,
                tt.code AS trade_code, tt.name_en AS trade_name,
                es.code AS stream_code, es.name_en AS stream_name,
                (SELECT COUNT(*) FROM students st WHERE st.school_id = ta.school_id AND st.class_id = ta.class_id AND st.status = 'ACTIVE') AS student_count,
                (SELECT COUNT(*) FROM academic_results ar WHERE ar.school_id = ta.school_id AND ar.class_id = ta.class_id AND ar.subject_id = ta.subject_id AND ar.academic_year_id = ta.academic_year_id AND COALESCE(ar.submission_status, 'DRAFT') = 'DRAFT') AS draft_count,
                (SELECT COUNT(*) FROM academic_results ar WHERE ar.school_id = ta.school_id AND ar.class_id = ta.class_id AND ar.subject_id = ta.subject_id AND ar.academic_year_id = ta.academic_year_id AND ar.submission_status = 'SUBMITTED') AS submitted_count,
                (SELECT COUNT(*) FROM academic_results ar WHERE ar.school_id = ta.school_id AND ar.class_id = ta.class_id AND ar.subject_id = ta.subject_id AND ar.academic_year_id = ta.academic_year_id AND ar.submission_status = 'APPROVED') AS approved_count,
                (SELECT COUNT(*) FROM academic_results ar WHERE ar.school_id = ta.school_id AND ar.class_id = ta.class_id AND ar.subject_id = ta.subject_id AND ar.academic_year_id = ta.academic_year_id AND ar.submission_status = 'RETURNED_FOR_CORRECTION') AS returned_count,
                (SELECT COUNT(*) FROM academic_results ar WHERE ar.school_id = ta.school_id AND ar.class_id = ta.class_id AND ar.subject_id = ta.subject_id AND ar.academic_year_id = ta.academic_year_id AND (ar.submission_status = 'PUBLISHED' OR ar.is_published = 1)) AS published_count
         FROM teacher_assignments ta
         JOIN classes c ON c.id = ta.class_id
         JOIN subjects s ON s.id = ta.subject_id
         JOIN academic_years ay ON ay.id = ta.academic_year_id
         LEFT JOIN technical_trades tt ON tt.id = ta.trade_id
         LEFT JOIN education_streams es ON es.id = ta.stream_id
         WHERE ta.school_id = ? AND ta.teacher_user_id = ? AND COALESCE(ta.is_active, 1) = 1
         ORDER BY ay.is_current DESC, c.level_order ASC, s.name ASC`
      )
      .all(sid, teacherUserId) as Array<Record<string, unknown>>;

    const assignedClassIds = Array.from(new Set(assignments.map((a) => Number(a.class_id))));
    let classes: Array<Record<string, unknown>> = [];
    if (assignedClassIds.length > 0) {
      const placeholders = assignedClassIds.map(() => '?').join(',');
      const classRows = db
        .prepare(
          `SELECT c.id, c.name, c.section, c.academic_year_id, ay.name AS academic_year_name,
                  c.education_system, c.pathway_type,
                  tt.code AS trade_code, tt.name_en AS trade_name,
                  es.code AS stream_code, es.name_en AS stream_name
           FROM classes c
           JOIN academic_years ay ON ay.id = c.academic_year_id
           LEFT JOIN technical_trades tt ON tt.id = c.trade_id
           LEFT JOIN education_streams es ON es.id = c.stream_id
           WHERE c.school_id = ? AND c.id IN (${placeholders})
           ORDER BY c.level_order ASC`
        )
        .all(sid, ...assignedClassIds) as Array<Record<string, unknown>>;

      const studentRows = db
        .prepare(
          `SELECT st.id, st.student_reg_no, st.full_name, st.gender, st.class_id, st.academic_year_id,
                  st.status, st.education_system, st.pathway_type,
                  tt.code AS trade_code, es.code AS stream_code,
                  p.full_name AS parent_name, p.phone AS parent_phone
           FROM students st
           LEFT JOIN parents p ON p.id = st.parent_id
           LEFT JOIN technical_trades tt ON tt.id = st.trade_id
           LEFT JOIN education_streams es ON es.id = st.stream_id
           WHERE st.school_id = ? AND st.class_id IN (${placeholders}) AND st.status = 'ACTIVE'
           ORDER BY st.full_name ASC`
        )
        .all(sid, ...assignedClassIds) as Array<Record<string, unknown>>;

      classes = classRows.map((c) => ({
        ...c,
        students: studentRows.filter((s) => Number(s.class_id) === Number(c.id)),
      }));
    }

    const academicYears = db
      .prepare(`SELECT * FROM academic_years WHERE school_id = ? ORDER BY is_current DESC, start_date DESC`)
      .all(sid);

    const announcements = db
      .prepare(`SELECT * FROM announcements WHERE school_id = ? ORDER BY created_at DESC LIMIT 12`)
      .all(sid);

    const events = db
      .prepare(`SELECT * FROM school_events WHERE school_id = ? ORDER BY start_date ASC LIMIT 12`)
      .all(sid);

    const timetable = db
      .prepare(
        `SELECT ts.*, c.name AS class_name, s.name AS subject_name
         FROM timetable_slots ts
         JOIN classes c ON c.id = ts.class_id
         JOIN subjects s ON s.id = ts.subject_id
         WHERE ts.school_id = ? AND ts.teacher_user_id = ?
         ORDER BY ts.day_of_week ASC, ts.start_time ASC`
      )
      .all(sid, teacherUserId);

    const submissionLogs = db
      .prepare(
        `SELECT msl.*, c.name AS class_name, s.name AS subject_name, s.code AS subject_code,
                ay.name AS academic_year_name, au.full_name AS actor_name
         FROM marks_submission_logs msl
         LEFT JOIN classes c ON c.id = msl.class_id
         LEFT JOIN subjects s ON s.id = msl.subject_id
         LEFT JOIN academic_years ay ON ay.id = msl.academic_year_id
         LEFT JOIN users au ON au.id = msl.actor_user_id
         WHERE msl.school_id = ? AND msl.teacher_user_id = ?
         ORDER BY msl.created_at DESC, msl.id DESC
         LIMIT 40`
      )
      .all(sid, teacherUserId);

    const returnedAlerts = db
      .prepare(
        `SELECT ar.id, ar.class_id, c.name AS class_name, ar.subject_id, s.name AS subject_name,
                ar.term, ar.review_note, ar.reviewed_at, st.full_name AS student_name
         FROM academic_results ar
         JOIN students st ON st.id = ar.student_id
         JOIN classes c ON c.id = ar.class_id
         JOIN subjects s ON s.id = ar.subject_id
         WHERE ar.school_id = ? AND ar.recorded_by = ? AND ar.submission_status = 'RETURNED_FOR_CORRECTION'
         ORDER BY ar.reviewed_at DESC LIMIT 25`
      )
      .all(sid, teacherUserId);

    res.json({
      profile: {
        ...profile,
        teacher_id_number: String(profile.staff_code || ''),
      },
      academicYears,
      assignments,
      classes,
      announcements,
      events,
      timetable,
      submissionLogs,
      returnedAlerts,
    });
  }
);

teacherPortalRouter.get(
  '/teacher/marks',
  authenticate,
  requireSchoolContext,
  requireRoles(...TEACHER_OR_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const classId = Number(req.query.classId);
    const subjectId = Number(req.query.subjectId);
    const term = String(req.query.term || 'Term 1').trim();
    const academicYearIdParam = req.query.academicYearId ? Number(req.query.academicYearId) : null;

    if (!classId || !subjectId) {
      res.status(400).json({ error: 'classId and subjectId are required.' });
      return;
    }

    const cls = db
      .prepare(`SELECT id, name, academic_year_id, trade_id, stream_id FROM classes WHERE id = ? AND school_id = ?`)
      .get(classId, sid) as
      | { id: number; name: string; academic_year_id: number; trade_id: number | null; stream_id: number | null }
      | undefined;
    if (!cls) {
      res.status(404).json({ error: 'Class not found in this school.' });
      return;
    }
    const ayId = academicYearIdParam || cls.academic_year_id;

    if (req.user!.role === 'teacher') {
      const assigned = db
        .prepare(
          `SELECT id, marks_deadline, term FROM teacher_assignments
           WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND subject_id = ? AND COALESCE(is_active, 1) = 1`
        )
        .get(sid, req.user!.id, classId, subjectId);
      if (!assigned) {
        res.status(403).json({ error: 'You are not assigned to teach or enter marks for this class and subject.' });
        return;
      }
    }

    const subject = db
      .prepare(`SELECT id, name, code, coefficient FROM subjects WHERE id = ? AND school_id = ?`)
      .get(subjectId, sid) as { id: number; name: string; code: string; coefficient: number } | undefined;
    if (!subject) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }

    const students = db
      .prepare(
        `SELECT st.id, st.student_reg_no, st.full_name, st.academic_year_id, st.class_id,
                sse.coefficient_snapshot, sse.ca_weight_pct, sse.practical_weight_pct, sse.exam_weight_pct,
                sse.subject_name_snapshot, sse.enrolment_type
         FROM students st
         LEFT JOIN student_subject_enrolments sse
           ON sse.school_id = st.school_id
           AND sse.student_id = st.id
           AND sse.subject_id = ?
           AND sse.academic_year_id = ?
           AND sse.status = 'ACTIVE'
         WHERE st.school_id = ? AND st.class_id = ? AND st.status = 'ACTIVE'
         ORDER BY st.full_name ASC`
      )
      .all(subjectId, ayId, sid, classId) as Array<Record<string, unknown>>;

    const existingResults = db
      .prepare(
        `SELECT * FROM academic_results
         WHERE school_id = ? AND class_id = ? AND subject_id = ? AND academic_year_id = ? AND term = ?`
      )
      .all(sid, classId, subjectId, ayId, term) as Array<Record<string, unknown>>;
    const byStudent = new Map<number, Record<string, unknown>>();
    for (const r of existingResults) {
      byStudent.set(Number(r.student_id), r);
    }

    const itemizedAssessments = db
      .prepare(
        `SELECT * FROM student_assessments
         WHERE school_id = ? AND class_id = ? AND subject_id = ? AND academic_year_id = ? AND term = ?
         ORDER BY assessment_date DESC, id DESC`
      )
      .all(sid, classId, subjectId, ayId, term) as Array<Record<string, unknown>>;

    const assignmentMeta = db
      .prepare(
        `SELECT ca_weight_pct, practical_weight_pct, exam_weight_pct, max_score, coefficient
         FROM class_subject_assignments
         WHERE school_id = ? AND academic_year_id = ? AND subject_id = ? AND (class_id = ? OR class_id IS NULL)
         ORDER BY CASE WHEN class_id = ? THEN 0 ELSE 1 END LIMIT 1`
      )
      .get(sid, ayId, subjectId, classId, classId) as
      | { ca_weight_pct: number; practical_weight_pct: number; exam_weight_pct: number; max_score: number; coefficient: number }
      | undefined;

    const logs = db
      .prepare(
        `SELECT msl.*, au.full_name AS actor_name
         FROM marks_submission_logs msl
         LEFT JOIN users au ON au.id = msl.actor_user_id
         WHERE msl.school_id = ? AND msl.class_id = ? AND msl.subject_id = ? AND msl.term = ?
         ORDER BY msl.created_at DESC, msl.id DESC
         LIMIT 25`
      )
      .all(sid, classId, subjectId, term);

    const rows = students.map((st) => {
      const existing = byStudent.get(Number(st.id));
      const caWeight = Number(existing?.ca_weight_pct ?? st.ca_weight_pct ?? assignmentMeta?.ca_weight_pct ?? 30);
      const pracWeight = Number(existing?.practical_weight_pct ?? st.practical_weight_pct ?? assignmentMeta?.practical_weight_pct ?? 0);
      const examWeight = Number(existing?.exam_weight_pct ?? st.exam_weight_pct ?? assignmentMeta?.exam_weight_pct ?? 70);
      const maxScore = Number(existing?.max_score ?? assignmentMeta?.max_score ?? 20) || 20;
      const totalScore = Number(existing?.total_score ?? 0);
      const percentage = existing
        ? Number(existing.percentage ?? Number(((totalScore / maxScore) * 100).toFixed(1)))
        : 0;

      return {
        studentId: Number(st.id),
        studentRegNo: String(st.student_reg_no),
        studentName: String(st.full_name),
        coefficient: Number(existing?.coefficient_snapshot ?? st.coefficient_snapshot ?? assignmentMeta?.coefficient ?? subject.coefficient ?? 1),
        weights: { caWeight, pracWeight, examWeight },
        resultId: existing ? Number(existing.id) : null,
        assessmentType: String(existing?.assessment_type || 'TERM_COMPOSITE'),
        caScore: Number(existing?.ca_score ?? 0),
        classTestScore: Number(existing?.class_test_score ?? 0),
        assignmentScore: Number(existing?.assignment_score ?? 0),
        practicalScore: Number(existing?.practical_score ?? 0),
        examScore: Number(existing?.exam_score ?? 0),
        totalScore,
        maxScore,
        percentage,
        weightedScore: Number(existing?.weighted_score ?? 0),
        gradeLetter: String(existing?.grade_letter || ''),
        remarks: String(existing?.remarks || ''),
        assessmentDate: String(existing?.assessment_date || ''),
        submissionStatus: String(
          existing?.submission_status || (existing?.is_published ? 'PUBLISHED' : 'DRAFT')
        ),
        reviewNote: String(existing?.review_note || ''),
        submittedAt: existing?.submitted_at || null,
        reviewedAt: existing?.reviewed_at || null,
        assessments: itemizedAssessments.filter((a) => Number(a.student_id) === Number(st.id)),
      };
    });

    res.json({
      classInfo: cls,
      subject,
      academicYearId: ayId,
      term,
      defaultWeights: {
        caWeight: assignmentMeta?.ca_weight_pct ?? 30,
        pracWeight: assignmentMeta?.practical_weight_pct ?? 0,
        examWeight: assignmentMeta?.exam_weight_pct ?? 70,
        maxScore: assignmentMeta?.max_score ?? 20,
      },
      rows,
      logs,
    });
  }
);

teacherPortalRouter.post(
  '/teacher/marks',
  authenticate,
  requireSchoolContext,
  requireRoles(...TEACHER_OR_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    try {
      assertTenantQuota(sid, { kind: 'mutation' });
    } catch (err) {
      if (handleQuotaError(res, err)) return;
      throw err;
    }

    const { classId, subjectId, academicYearId, term, submitNow, entries } = req.body ?? {};
    const cid = Number(classId);
    const subId = Number(subjectId);
    const termStr = String(term || 'Term 1').trim();
    const entryList: Array<Record<string, unknown>> = Array.isArray(entries)
      ? entries
      : req.body?.studentId
        ? [req.body]
        : [];

    if (!cid || !subId || !termStr || entryList.length === 0) {
      res.status(400).json({ error: 'classId, subjectId, term, and at least one student mark entry are required.' });
      return;
    }

    const cls = db
      .prepare(`SELECT id, academic_year_id FROM classes WHERE id = ? AND school_id = ?`)
      .get(cid, sid) as { id: number; academic_year_id: number } | undefined;
    if (!cls) {
      res.status(404).json({ error: 'Class not found in this school.' });
      return;
    }
    const ayId = Number(academicYearId || cls.academic_year_id);

    if (req.user!.role === 'teacher') {
      const assigned = db
        .prepare(
          `SELECT id FROM teacher_assignments
           WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND subject_id = ? AND COALESCE(is_active, 1) = 1`
        )
        .get(sid, req.user!.id, cid, subId);
      if (!assigned) {
        res.status(403).json({ error: 'Teachers can only enter marks for their assigned classes and subjects.' });
        return;
      }
    }

    const subjectRow = db
      .prepare(`SELECT id, name, coefficient FROM subjects WHERE id = ? AND school_id = ?`)
      .get(subId, sid) as { id: number; name: string; coefficient: number } | undefined;
    if (!subjectRow) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }

    const assignMeta = db
      .prepare(
        `SELECT ca_weight_pct, practical_weight_pct, exam_weight_pct, max_score, coefficient
         FROM class_subject_assignments
         WHERE school_id = ? AND academic_year_id = ? AND subject_id = ? AND (class_id = ? OR class_id IS NULL)
         ORDER BY CASE WHEN class_id = ? THEN 0 ELSE 1 END LIMIT 1`
      )
      .get(sid, ayId, subId, cid, cid) as
      | { ca_weight_pct: number; practical_weight_pct: number; exam_weight_pct: number; max_score: number; coefficient: number }
      | undefined;

    const targetStatus = submitNow ? 'SUBMITTED' : 'DRAFT';
    const savedResults: Array<{ studentId: number; totalScore: number; maxScore: number; percentage: number; gradeLetter: string; submissionStatus: string }> = [];

    try {
      db.transaction(() => {
        for (const item of entryList) {
          const studentId = Number(item.studentId);
          if (!studentId) continue;

          const student = db
            .prepare(`SELECT id, class_id, academic_year_id FROM students WHERE id = ? AND school_id = ?`)
            .get(studentId, sid) as { id: number; class_id: number | null; academic_year_id: number | null } | undefined;
          if (!student || Number(student.class_id) !== cid) {
            throw new Error(`Student #${studentId} does not belong to the selected class.`);
          }

          const existing = db
            .prepare(
              `SELECT * FROM academic_results
               WHERE school_id = ? AND student_id = ? AND academic_year_id = ? AND subject_id = ? AND term = ?`
            )
            .get(sid, studentId, ayId, subId, termStr) as Record<string, unknown> | undefined;

          if (
            req.user!.role === 'teacher' &&
            existing &&
            ['APPROVED', 'PUBLISHED'].includes(String(existing.submission_status || ''))
          ) {
            throw new Error(
              `Marks for student #${studentId} are already ${String(existing.submission_status)} and locked. Ask a School Administrator to return them for correction first.`
            );
          }

          const enrolment = db
            .prepare(
              `SELECT * FROM student_subject_enrolments
               WHERE school_id = ? AND student_id = ? AND academic_year_id = ? AND subject_id = ? AND status = 'ACTIVE'`
            )
            .get(sid, studentId, ayId, subId) as Record<string, unknown> | undefined;

          const assessTypeRaw = String(item.assessmentType || 'TERM_COMPOSITE').toUpperCase();
          const assessmentType = VALID_ASSESSMENT_TYPES.has(assessTypeRaw) ? assessTypeRaw : 'TERM_COMPOSITE';
          const maxScore = Math.max(1, Number(item.maxScore ?? existing?.max_score ?? assignMeta?.max_score ?? 20));
          const assessmentDate = String(item.assessmentDate || existing?.assessment_date || new Date().toISOString().slice(0, 10)).trim();
          const remarks = String(item.remarks ?? item.teacherComment ?? existing?.remarks ?? '').trim();

          let caScore = item.caScore !== undefined ? Number(item.caScore) : Number(existing?.ca_score ?? 0);
          let classTestScore = item.classTestScore !== undefined ? Number(item.classTestScore) : Number(existing?.class_test_score ?? 0);
          let assignmentScore = item.assignmentScore !== undefined ? Number(item.assignmentScore) : Number(existing?.assignment_score ?? 0);
          let practicalScore = item.practicalScore !== undefined ? Number(item.practicalScore) : Number(existing?.practical_score ?? 0);
          let examScore = item.examScore !== undefined ? Number(item.examScore) : Number(existing?.exam_score ?? 0);

          if (item.obtainedScore !== undefined && assessmentType !== 'TERM_COMPOSITE') {
            const singleObt = Number(item.obtainedScore);
            if (singleObt < 0 || singleObt > maxScore) {
              throw new Error(`Obtained mark (${singleObt}) must be between 0 and max score (${maxScore}).`);
            }
            if (assessmentType === 'CLASS_TEST') classTestScore = singleObt;
            else if (assessmentType === 'ASSIGNMENT') assignmentScore = singleObt;
            else if (assessmentType === 'CONTINUOUS_ASSESSMENT') caScore = singleObt;
            else if (assessmentType === 'PRACTICAL') practicalScore = singleObt;
            else if (assessmentType === 'EXAM') examScore = singleObt;
          }

          for (const v of [caScore, classTestScore, assignmentScore, practicalScore, examScore]) {
            if (!Number.isFinite(v) || v < 0 || v > maxScore) {
              throw new Error(`Scores must be valid numbers between 0 and ${maxScore}.`);
            }
          }

          let caW = Number(existing?.ca_weight_pct ?? enrolment?.ca_weight_pct ?? assignMeta?.ca_weight_pct ?? 30);
          let pracW = Number(existing?.practical_weight_pct ?? enrolment?.practical_weight_pct ?? assignMeta?.practical_weight_pct ?? 0);
          let examW = Number(existing?.exam_weight_pct ?? enrolment?.exam_weight_pct ?? assignMeta?.exam_weight_pct ?? 70);
          if (Math.round(caW + pracW + examW) !== 100) {
            caW = 30;
            pracW = 0;
            examW = 70;
          }

          // Compute effective Continuous component: average of provided formative marks if CA itself isn't sole entry
          const formativeParts: number[] = [];
          if (caScore > 0 || (classTestScore === 0 && assignmentScore === 0)) formativeParts.push(caScore);
          if (classTestScore > 0) formativeParts.push(classTestScore);
          if (assignmentScore > 0) formativeParts.push(assignmentScore);
          const effectiveCa =
            formativeParts.length > 0
              ? formativeParts.reduce((a, b) => a + b, 0) / formativeParts.length
              : 0;

          const totalScore = Number(((effectiveCa * caW + practicalScore * pracW + examScore * examW) / 100).toFixed(2));
          const percentage = Number(((totalScore / maxScore) * 100).toFixed(1));
          const gradeLetter = gradeFromPct(percentage);
          const coef = Number(existing?.coefficient_snapshot ?? enrolment?.coefficient_snapshot ?? assignMeta?.coefficient ?? subjectRow.coefficient ?? 1);
          const weightedScore = Number((totalScore * coef).toFixed(2));
          const subjNameSnap = String(existing?.subject_name_snapshot || enrolment?.subject_name_snapshot || subjectRow.name);
          const versionId = existing?.curriculum_version_id ?? enrolment?.curriculum_version_id ?? null;

          db.prepare(
            `INSERT INTO academic_results (
              school_id, student_id, academic_year_id, class_id, subject_id, term,
              assessment_type, ca_score, class_test_score, assignment_score, practical_score, exam_score,
              total_score, max_score, percentage, coefficient_snapshot, weighted_score,
              curriculum_version_id, subject_name_snapshot, ca_weight_pct, practical_weight_pct, exam_weight_pct,
              grade_letter, remarks, assessment_date, submission_status, submitted_at, is_published, recorded_by, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, datetime('now'))
            ON CONFLICT(school_id, student_id, academic_year_id, subject_id, term) DO UPDATE SET
              assessment_type = excluded.assessment_type,
              ca_score = excluded.ca_score,
              class_test_score = excluded.class_test_score,
              assignment_score = excluded.assignment_score,
              practical_score = excluded.practical_score,
              exam_score = excluded.exam_score,
              total_score = excluded.total_score,
              max_score = excluded.max_score,
              percentage = excluded.percentage,
              coefficient_snapshot = excluded.coefficient_snapshot,
              weighted_score = excluded.weighted_score,
              ca_weight_pct = excluded.ca_weight_pct,
              practical_weight_pct = excluded.practical_weight_pct,
              exam_weight_pct = excluded.exam_weight_pct,
              grade_letter = excluded.grade_letter,
              remarks = excluded.remarks,
              assessment_date = excluded.assessment_date,
              submission_status = excluded.submission_status,
              submitted_at = CASE WHEN excluded.submission_status = 'SUBMITTED' THEN datetime('now') ELSE academic_results.submitted_at END,
              is_published = 0,
              recorded_by = excluded.recorded_by,
              updated_at = datetime('now')`
          ).run(
            sid,
            studentId,
            ayId,
            cid,
            subId,
            termStr,
            assessmentType,
            caScore,
            classTestScore,
            assignmentScore,
            practicalScore,
            examScore,
            totalScore,
            maxScore,
            percentage,
            coef,
            weightedScore,
            versionId ? Number(versionId) : null,
            subjNameSnap,
            caW,
            pracW,
            examW,
            gradeLetter,
            remarks,
            assessmentDate,
            targetStatus,
            submitNow ? new Date().toISOString() : null,
            req.user!.id
          );

          if (item.recordAssessmentEntry !== false) {
            const obtained =
              item.obtainedScore !== undefined
                ? Number(item.obtainedScore)
                : assessmentType === 'CLASS_TEST'
                  ? classTestScore
                  : assessmentType === 'ASSIGNMENT'
                    ? assignmentScore
                    : assessmentType === 'CONTINUOUS_ASSESSMENT'
                      ? caScore
                      : assessmentType === 'PRACTICAL'
                        ? practicalScore
                        : assessmentType === 'EXAM'
                          ? examScore
                          : totalScore;
            const itemPct = Number(((obtained / maxScore) * 100).toFixed(1));
            db.prepare(
              `INSERT INTO student_assessments (
                school_id, student_id, academic_year_id, class_id, subject_id, teacher_user_id,
                term, assessment_type, title, assessment_date, obtained_score, max_score, percentage,
                grade_letter, teacher_comment, submission_status, submitted_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              sid,
              studentId,
              ayId,
              cid,
              subId,
              req.user!.id,
              termStr,
              assessmentType,
              String(item.assessmentTitle || assessmentType.replace(/_/g, ' ')).trim(),
              assessmentDate,
              obtained,
              maxScore,
              itemPct,
              gradeFromPct(itemPct),
              remarks,
              targetStatus,
              submitNow ? new Date().toISOString() : null
            );
          }

          savedResults.push({
            studentId,
            totalScore,
            maxScore,
            percentage,
            gradeLetter,
            submissionStatus: targetStatus,
          });
        }

        if (savedResults.length > 0) {
          db.prepare(
            `INSERT INTO marks_submission_logs (
              school_id, teacher_user_id, academic_year_id, class_id, subject_id, term,
              action, entries_count, status_snapshot, note, actor_user_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            sid,
            req.user!.id,
            ayId,
            cid,
            subId,
            termStr,
            submitNow ? 'SUBMITTED' : 'SAVED_DRAFT',
            savedResults.length,
            targetStatus,
            submitNow ? 'Marks saved and submitted for administration review' : 'Saved assessment draft',
            req.user!.id
          );
        }
      })();
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    res.status(201).json({
      ok: true,
      savedCount: savedResults.length,
      submissionStatus: targetStatus,
      results: savedResults,
    });
  }
);

teacherPortalRouter.post(
  '/teacher/marks/submit',
  authenticate,
  requireSchoolContext,
  requireRoles(...TEACHER_OR_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    try {
      assertTenantQuota(sid, { kind: 'mutation' });
    } catch (err) {
      if (handleQuotaError(res, err)) return;
      throw err;
    }

    const { classId, subjectId, academicYearId, term, note } = req.body ?? {};
    const cid = Number(classId);
    const subId = Number(subjectId);
    const termStr = String(term || 'Term 1').trim();
    if (!cid || !subId || !termStr) {
      res.status(400).json({ error: 'classId, subjectId, and term are required.' });
      return;
    }

    if (req.user!.role === 'teacher') {
      const assigned = db
        .prepare(
          `SELECT id FROM teacher_assignments
           WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND subject_id = ? AND COALESCE(is_active, 1) = 1`
        )
        .get(sid, req.user!.id, cid, subId);
      if (!assigned) {
        res.status(403).json({ error: 'You are not assigned to this class and subject.' });
        return;
      }
    }

    const cls = db.prepare(`SELECT academic_year_id FROM classes WHERE id = ? AND school_id = ?`).get(cid, sid) as
      | { academic_year_id: number }
      | undefined;
    const ayId = Number(academicYearId || cls?.academic_year_id || 0);

    let submitted = 0;
    db.transaction(() => {
      const upd = db
        .prepare(
          `UPDATE academic_results SET
            submission_status = 'SUBMITTED',
            submitted_at = datetime('now'),
            updated_at = datetime('now')
           WHERE school_id = ? AND class_id = ? AND subject_id = ? AND term = ?
             ${ayId ? 'AND academic_year_id = ?' : ''}
             AND COALESCE(submission_status, 'DRAFT') IN ('DRAFT', 'RETURNED_FOR_CORRECTION')`
        )
        .run(...(ayId ? [sid, cid, subId, termStr, ayId] : [sid, cid, subId, termStr]));
      submitted = upd.changes;

      db.prepare(
        `UPDATE student_assessments SET
          submission_status = 'SUBMITTED',
          submitted_at = datetime('now'),
          updated_at = datetime('now')
         WHERE school_id = ? AND class_id = ? AND subject_id = ? AND term = ?
           ${ayId ? 'AND academic_year_id = ?' : ''}
           AND submission_status IN ('DRAFT', 'RETURNED_FOR_CORRECTION')`
      ).run(...(ayId ? [sid, cid, subId, termStr, ayId] : [sid, cid, subId, termStr]));

      if (submitted > 0) {
        db.prepare(
          `INSERT INTO marks_submission_logs (
            school_id, teacher_user_id, academic_year_id, class_id, subject_id, term,
            action, entries_count, status_snapshot, note, actor_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, 'SUBMITTED', ?, 'SUBMITTED', ?, ?)`
        ).run(
          sid,
          req.user!.id,
          ayId || null,
          cid,
          subId,
          termStr,
          submitted,
          String(note || 'Submitted term marks batch for school administration review').trim(),
          req.user!.id
        );
      }
    })();

    if (submitted === 0) {
      res.status(400).json({ error: 'No draft or returned marks found to submit for this class, subject, and term.' });
      return;
    }

    res.json({ ok: true, submitted, submissionStatus: 'SUBMITTED' });
  }
);

teacherPortalRouter.get(
  '/school/classes/:id/report-cards',
  authenticate,
  requireSchoolContext,
  requireRoles(...TEACHER_OR_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const classId = Number(req.params.id);
    const term = String(req.query.term || 'Term 1').trim();

    if (req.user!.role === 'teacher') {
      const assigned = db
        .prepare(
          `SELECT id FROM teacher_assignments
           WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND COALESCE(is_active, 1) = 1`
        )
        .get(sid, req.user!.id, classId);
      if (!assigned) {
        res.status(403).json({ error: 'Access denied to report cards outside your assigned classes.' });
        return;
      }
    }

    const students = db
      .prepare(
        `SELECT st.id, st.student_reg_no, st.full_name, st.class_id, st.academic_year_id
         FROM students st
         WHERE st.school_id = ? AND st.class_id = ? AND st.status = 'ACTIVE'
         ORDER BY st.full_name ASC`
      )
      .all(sid, classId) as Array<{ id: number; student_reg_no: string; full_name: string; class_id: number; academic_year_id: number }>;

    const cards = students.map((st) => {
      const agg = db
        .prepare(
          `SELECT COUNT(*) AS subject_count,
                  SUM(CASE WHEN is_published = 1 OR submission_status = 'PUBLISHED' THEN 1 ELSE 0 END) AS published_count,
                  SUM(coefficient_snapshot) AS total_coef,
                  SUM(weighted_score) AS total_weighted
           FROM academic_results
           WHERE school_id = ? AND student_id = ? AND term = ?`
        )
        .get(sid, st.id, term) as {
        subject_count: number;
        published_count: number;
        total_coef: number | null;
        total_weighted: number | null;
      };
      const rcRec = db
        .prepare(
          `SELECT verification_code, status, issued_at
           FROM report_card_records
           WHERE school_id = ? AND student_id = ? AND academic_year_id = ? AND term = ?`
        )
        .get(sid, st.id, st.academic_year_id, term) as
        | { verification_code: string; status: string; issued_at: string }
        | undefined;

      const totalCoef = Number(agg?.total_coef || 0);
      const weightedAverage = totalCoef > 0 ? Number((Number(agg?.total_weighted || 0) / totalCoef).toFixed(2)) : 0;

      return {
        studentId: st.id,
        studentRegNo: st.student_reg_no,
        studentName: st.full_name,
        subjectCount: Number(agg?.subject_count || 0),
        publishedCount: Number(agg?.published_count || 0),
        weightedAverage,
        percentage: Number(((weightedAverage / 20) * 100).toFixed(1)),
        verificationCode: rcRec?.verification_code || null,
        verificationStatus: rcRec?.status || null,
      };
    });

    cards.sort((a, b) => b.weightedAverage - a.weightedAverage);
    res.json({
      classId,
      term,
      reportCards: cards.map((c, idx) => ({ ...c, rank: c.subjectCount > 0 ? idx + 1 : null })),
    });
  }
);
