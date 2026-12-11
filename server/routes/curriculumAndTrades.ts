import crypto from 'crypto';
import { Router } from 'express';
import { db, logAudit } from '../db.ts';
import { authenticate, requireRoles, requireSchoolContext } from '../security.ts';
import {
  enrolStudentIntoCurriculumSubjects,
  generateCurriculumPdfBuffer,
  generateReportCardPdfBuffer,
  resolveCurriculumForTarget,
  STARTER_GENERAL_STREAMS,
  STARTER_TECHNICAL_TRADES,
  upsertOfficialReportCardRecord,
} from '../services/curriculumService.ts';
import { getOrInitScannerConfig } from '../services/reportCardScannerService.ts';

export const curriculumAndTradesRouter = Router();

const ACADEMIC_ADMIN_ROLES = ['platform_super_admin', 'school_owner', 'principal'] as const;
const TEACHING_ROLES = ['platform_super_admin', 'school_owner', 'principal', 'teacher'] as const;

// ---------------------------------------------------------------------------
// 1. OVERVIEW & STARTER PRESETS (OPTIONAL — NEVER HARDCODED OR CLOSED)
// ---------------------------------------------------------------------------

curriculumAndTradesRouter.get('/school/curriculum/overview', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;

  const academicYears = db
    .prepare(`SELECT * FROM academic_years WHERE school_id = ? ORDER BY is_current DESC, start_date DESC`)
    .all(sid);
  const trades = db
    .prepare(`SELECT * FROM technical_trades WHERE school_id = ? ORDER BY system_code ASC, name_en ASC`)
    .all(sid);
  const streams = db
    .prepare(`SELECT * FROM education_streams WHERE school_id = ? ORDER BY system_code ASC, stream_category ASC, name_en ASC`)
    .all(sid);
  const subjects = db
    .prepare(`SELECT * FROM subjects WHERE school_id = ? ORDER BY name ASC`)
    .all(sid);
  const electiveGroups = db
    .prepare(
      `SELECT seg.*, ay.name AS academic_year_name, tt.name_en AS trade_name, es.name_en AS stream_name, c.name AS class_name
       FROM subject_elective_groups seg
       JOIN academic_years ay ON ay.id = seg.academic_year_id
       LEFT JOIN technical_trades tt ON tt.id = seg.trade_id
       LEFT JOIN education_streams es ON es.id = seg.stream_id
       LEFT JOIN classes c ON c.id = seg.class_id
       WHERE seg.school_id = ?
       ORDER BY seg.id DESC`
    )
    .all(sid);
  const curriculumVersions = db
    .prepare(
      `SELECT cv.*, ay.name AS academic_year_name, u.full_name AS published_by_name
       FROM curriculum_versions cv
       JOIN academic_years ay ON ay.id = cv.academic_year_id
       LEFT JOIN users u ON u.id = cv.published_by
       WHERE cv.school_id = ?
       ORDER BY cv.academic_year_id DESC, cv.version DESC`
    )
    .all(sid);
  const assignments = db
    .prepare(
      `SELECT csa.*, ay.name AS academic_year_name,
              s.name AS subject_name, s.name_en AS subject_name_en, s.name_fr AS subject_name_fr, s.code AS subject_code, s.subject_type,
              tt.code AS trade_code, tt.name_en AS trade_name_en, tt.name_fr AS trade_name_fr,
              es.code AS stream_code, es.name_en AS stream_name_en, es.name_fr AS stream_name_fr, es.stream_category,
              c.name AS class_name,
              seg.name_en AS elective_group_name,
              ps.name AS prerequisite_subject_name
       FROM class_subject_assignments csa
       JOIN academic_years ay ON ay.id = csa.academic_year_id
       JOIN subjects s ON s.id = csa.subject_id
       LEFT JOIN technical_trades tt ON tt.id = csa.trade_id
       LEFT JOIN education_streams es ON es.id = csa.stream_id
       LEFT JOIN classes c ON c.id = csa.class_id
       LEFT JOIN subject_elective_groups seg ON seg.id = csa.elective_group_id
       LEFT JOIN subjects ps ON ps.id = csa.prerequisite_subject_id
       WHERE csa.school_id = ?
       ORDER BY csa.academic_year_id DESC, csa.is_compulsory DESC, s.name ASC`
    )
    .all(sid);
  const teacherAssignments = db
    .prepare(
      `SELECT ta.*, u.full_name AS teacher_name, c.name AS class_name, s.name AS subject_name, s.code AS subject_code,
              ay.name AS academic_year_name, tt.name_en AS trade_name, es.name_en AS stream_name
       FROM teacher_assignments ta
       JOIN users u ON u.id = ta.teacher_user_id
       JOIN classes c ON c.id = ta.class_id
       JOIN subjects s ON s.id = ta.subject_id
       JOIN academic_years ay ON ay.id = ta.academic_year_id
       LEFT JOIN technical_trades tt ON tt.id = ta.trade_id
       LEFT JOIN education_streams es ON es.id = ta.stream_id
       WHERE ta.school_id = ?
       ORDER BY ay.name DESC, u.full_name ASC`
    )
    .all(sid);

  res.json({
    academicYears,
    trades,
    streams,
    subjects,
    electiveGroups,
    curriculumVersions,
    assignments,
    teacherAssignments,
    starterPresets: {
      technicalTrades: STARTER_TECHNICAL_TRADES,
      generalStreams: STARTER_GENERAL_STREAMS,
    },
  });
});

// ---------------------------------------------------------------------------
// 2. SECTION 25 — TECHNICAL TRADES & SPECIALIZATIONS
// ---------------------------------------------------------------------------

curriculumAndTradesRouter.post(
  '/school/trades/seed-presets',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const systemCode = String(req.body?.systemCode || 'ANGLOPHONE').toUpperCase();
    if (!['ANGLOPHONE', 'FRANCOPHONE'].includes(systemCode)) {
      res.status(400).json({ error: 'systemCode must be ANGLOPHONE or FRANCOPHONE.' });
      return;
    }
    const selectedCodes: string[] = Array.isArray(req.body?.codes)
      ? req.body.codes.map((c: unknown) => String(c).toUpperCase())
      : STARTER_TECHNICAL_TRADES.map((t) => t.code);

    const ins = db.prepare(
      `INSERT OR IGNORE INTO technical_trades (
        school_id, system_code, code, name_en, name_fr, description_en, description_fr, practical_focus, is_active, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );

    let added = 0;
    db.transaction(() => {
      for (const preset of STARTER_TECHNICAL_TRADES) {
        if (!selectedCodes.includes(preset.code)) continue;
        const r = ins.run(
          req.effectiveSchoolId,
          systemCode,
          preset.code,
          preset.nameEn,
          preset.nameFr,
          preset.practicalFocus,
          preset.practicalFocus,
          preset.practicalFocus,
          req.user!.id
        );
        if (r.changes > 0) added += 1;
      }
    })();

    logAudit({
      schoolId: req.effectiveSchoolId!,
      actorUserId: req.user!.id,
      entityType: 'technical_trade',
      entityId: systemCode,
      action: 'TRADE_STARTER_PRESETS_IMPORTED',
      details: { systemCode, added },
      ipAddress: req.ip,
    });

    res.status(201).json({ ok: true, added });
  }
);

curriculumAndTradesRouter.post(
  '/school/trades',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const { systemCode, code, nameEn, nameFr, descriptionEn, descriptionFr, practicalFocus, examBoard } = req.body ?? {};
    const sys = String(systemCode || 'ANGLOPHONE').toUpperCase();
    if (!['ANGLOPHONE', 'FRANCOPHONE'].includes(sys) || !code || !nameEn) {
      res.status(400).json({ error: 'Valid systemCode (ANGLOPHONE/FRANCOPHONE), trade code, and English name are required.' });
      return;
    }
    const cleanCode = String(code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    try {
      const r = db
        .prepare(
          `INSERT INTO technical_trades (
            school_id, system_code, code, name_en, name_fr, description_en, description_fr, practical_focus, exam_board, is_active, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          req.effectiveSchoolId,
          sys,
          cleanCode,
          String(nameEn).trim(),
          String(nameFr || nameEn).trim(),
          String(descriptionEn || '').trim(),
          String(descriptionFr || '').trim(),
          String(practicalFocus || '').trim(),
          String(examBoard || '').trim(),
          req.user!.id
        );
      const id = Number(r.lastInsertRowid);
      logAudit({
        schoolId: req.effectiveSchoolId!,
        actorUserId: req.user!.id,
        entityType: 'technical_trade',
        entityId: id,
        action: 'TRADE_CREATED',
        details: { systemCode: sys, code: cleanCode, nameEn },
        ipAddress: req.ip,
      });
      res.status(201).json({ id, code: cleanCode });
    } catch {
      res.status(409).json({ error: `A trade with code "${cleanCode}" already exists under ${sys} in this school.` });
    }
  }
);

curriculumAndTradesRouter.patch(
  '/school/trades/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const id = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const existing = db.prepare(`SELECT * FROM technical_trades WHERE id = ? AND school_id = ?`).get(id, sid);
    if (!existing) {
      res.status(404).json({ error: 'Technical trade not found.' });
      return;
    }
    const { code, nameEn, nameFr, descriptionEn, descriptionFr, practicalFocus, examBoard, isActive } = req.body ?? {};
    db.prepare(
      `UPDATE technical_trades SET
        code = COALESCE(?, code),
        name_en = COALESCE(?, name_en),
        name_fr = COALESCE(?, name_fr),
        description_en = COALESCE(?, description_en),
        description_fr = COALESCE(?, description_fr),
        practical_focus = COALESCE(?, practical_focus),
        exam_board = COALESCE(?, exam_board),
        is_active = COALESCE(?, is_active),
        updated_at = datetime('now')
       WHERE id = ? AND school_id = ?`
    ).run(
      code ? String(code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_') : null,
      nameEn ?? null,
      nameFr ?? null,
      descriptionEn ?? null,
      descriptionFr ?? null,
      practicalFocus ?? null,
      examBoard ?? null,
      isActive === undefined ? null : isActive ? 1 : 0,
      id,
      sid
    );
    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'technical_trade',
      entityId: id,
      action: isActive === false ? 'TRADE_DEACTIVATED' : 'TRADE_UPDATED',
      details: req.body ?? {},
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }
);

curriculumAndTradesRouter.delete(
  '/school/trades/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const id = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const stuCnt = (db.prepare(`SELECT COUNT(*) AS c FROM students WHERE trade_id = ? AND school_id = ?`).get(id, sid) as { c: number }).c;
    const admCnt = (db.prepare(`SELECT COUNT(*) AS c FROM admissions WHERE trade_id = ? AND school_id = ?`).get(id, sid) as { c: number }).c;
    const feeCnt = (db.prepare(`SELECT COUNT(*) AS c FROM fee_structures WHERE trade_id = ? AND school_id = ?`).get(id, sid) as { c: number }).c;
    if (stuCnt > 0 || admCnt > 0 || feeCnt > 0) {
      res.status(409).json({
        error: 'Cannot delete a trade referenced by students, admissions, or fees. Deactivate it instead to preserve historical integrity.',
      });
      return;
    }
    const del = db.prepare(`DELETE FROM technical_trades WHERE id = ? AND school_id = ?`).run(id, sid);
    if (del.changes === 0) {
      res.status(404).json({ error: 'Technical trade not found.' });
      return;
    }
    res.json({ ok: true });
  }
);

// ---------------------------------------------------------------------------
// 3. SECTION 26 — GENERAL EDUCATION STREAMS & FRANCOPHONE SERIES
// ---------------------------------------------------------------------------

curriculumAndTradesRouter.post(
  '/school/streams/seed-presets',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const systemFilter = req.body?.systemCode ? String(req.body.systemCode).toUpperCase() : '';
    const ins = db.prepare(
      `INSERT OR IGNORE INTO education_streams (
        school_id, system_code, pathway_type, stream_category, code, name_en, name_fr,
        description_en, description_fr, min_electives, max_electives, is_active, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );

    let added = 0;
    db.transaction(() => {
      for (const s of STARTER_GENERAL_STREAMS) {
        if (systemFilter && s.systemCode !== systemFilter) continue;
        const r = ins.run(
          req.effectiveSchoolId,
          s.systemCode,
          s.pathwayType,
          s.streamCategory,
          s.code,
          s.nameEn,
          s.nameFr,
          s.descriptionEn,
          s.descriptionFr,
          s.minElectives,
          s.maxElectives,
          req.user!.id
        );
        if (r.changes > 0) added += 1;
      }
    })();

    res.status(201).json({ ok: true, added });
  }
);

curriculumAndTradesRouter.post(
  '/school/streams',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const {
      systemCode,
      pathwayType,
      streamCategory,
      code,
      nameEn,
      nameFr,
      descriptionEn,
      descriptionFr,
      minElectives,
      maxElectives,
    } = req.body ?? {};
    const sys = String(systemCode || 'ANGLOPHONE').toUpperCase();
    const pType = String(pathwayType || 'GENERAL').toUpperCase();
    const cat = String(streamCategory || (sys === 'FRANCOPHONE' ? 'SERIES' : 'STREAM')).toUpperCase();
    if (!['ANGLOPHONE', 'FRANCOPHONE'].includes(sys) || !['STREAM', 'SERIES'].includes(cat) || !code || !nameEn) {
      res.status(400).json({ error: 'Valid systemCode, streamCategory (STREAM/SERIES), code, and nameEn are required.' });
      return;
    }
    const cleanCode = String(code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    try {
      const r = db
        .prepare(
          `INSERT INTO education_streams (
            school_id, system_code, pathway_type, stream_category, code, name_en, name_fr,
            description_en, description_fr, min_electives, max_electives, is_active, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          req.effectiveSchoolId,
          sys,
          pType,
          cat,
          cleanCode,
          String(nameEn).trim(),
          String(nameFr || nameEn).trim(),
          String(descriptionEn || '').trim(),
          String(descriptionFr || '').trim(),
          Number(minElectives ?? 0),
          Number(maxElectives ?? 4),
          req.user!.id
        );
      res.status(201).json({ id: Number(r.lastInsertRowid), code: cleanCode });
    } catch {
      res.status(409).json({ error: `Stream/Series with code "${cleanCode}" already exists under ${sys}.` });
    }
  }
);

curriculumAndTradesRouter.patch(
  '/school/streams/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const id = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const existing = db.prepare(`SELECT * FROM education_streams WHERE id = ? AND school_id = ?`).get(id, sid);
    if (!existing) {
      res.status(404).json({ error: 'Stream / Series not found.' });
      return;
    }
    const { nameEn, nameFr, descriptionEn, descriptionFr, minElectives, maxElectives, isActive } = req.body ?? {};
    db.prepare(
      `UPDATE education_streams SET
        name_en = COALESCE(?, name_en),
        name_fr = COALESCE(?, name_fr),
        description_en = COALESCE(?, description_en),
        description_fr = COALESCE(?, description_fr),
        min_electives = COALESCE(?, min_electives),
        max_electives = COALESCE(?, max_electives),
        is_active = COALESCE(?, is_active),
        updated_at = datetime('now')
       WHERE id = ? AND school_id = ?`
    ).run(
      nameEn ?? null,
      nameFr ?? null,
      descriptionEn ?? null,
      descriptionFr ?? null,
      minElectives !== undefined ? Number(minElectives) : null,
      maxElectives !== undefined ? Number(maxElectives) : null,
      isActive === undefined ? null : isActive ? 1 : 0,
      id,
      sid
    );
    res.json({ ok: true });
  }
);

curriculumAndTradesRouter.delete(
  '/school/streams/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const id = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const stuCnt = (db.prepare(`SELECT COUNT(*) AS c FROM students WHERE stream_id = ? AND school_id = ?`).get(id, sid) as { c: number }).c;
    const admCnt = (db.prepare(`SELECT COUNT(*) AS c FROM admissions WHERE stream_id = ? AND school_id = ?`).get(id, sid) as { c: number }).c;
    const feeCnt = (db.prepare(`SELECT COUNT(*) AS c FROM fee_structures WHERE stream_id = ? AND school_id = ?`).get(id, sid) as { c: number }).c;
    if (stuCnt > 0 || admCnt > 0 || feeCnt > 0) {
      res.status(409).json({
        error: 'Cannot delete a stream/series referenced by students, admissions, or fees. Deactivate it instead.',
      });
      return;
    }
    const del = db.prepare(`DELETE FROM education_streams WHERE id = ? AND school_id = ?`).run(id, sid);
    if (del.changes === 0) {
      res.status(404).json({ error: 'Stream / Series not found.' });
      return;
    }
    res.json({ ok: true });
  }
);

// ---------------------------------------------------------------------------
// 4. SUBJECTS CATALOGUE (BILINGUAL), ELECTIVE GROUPS & CURRICULUM VERSIONS
// ---------------------------------------------------------------------------

curriculumAndTradesRouter.patch(
  '/school/subjects/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const id = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const existing = db.prepare(`SELECT * FROM subjects WHERE id = ? AND school_id = ?`).get(id, sid);
    if (!existing) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    const {
      name,
      nameEn,
      nameFr,
      descriptionEn,
      descriptionFr,
      subjectType,
      department,
      coefficient,
      defaultHasPractical,
      isActive,
    } = req.body ?? {};
    db.prepare(
      `UPDATE subjects SET
        name = COALESCE(?, name),
        name_en = COALESCE(?, name_en),
        name_fr = COALESCE(?, name_fr),
        description_en = COALESCE(?, description_en),
        description_fr = COALESCE(?, description_fr),
        subject_type = COALESCE(?, subject_type),
        department = COALESCE(?, department),
        coefficient = COALESCE(?, coefficient),
        default_has_practical = COALESCE(?, default_has_practical),
        is_active = COALESCE(?, is_active)
       WHERE id = ? AND school_id = ?`
    ).run(
      name ?? nameEn ?? null,
      nameEn ?? name ?? null,
      nameFr ?? null,
      descriptionEn ?? null,
      descriptionFr ?? null,
      subjectType ? String(subjectType).toUpperCase() : null,
      department ?? null,
      coefficient !== undefined ? Number(coefficient) : null,
      defaultHasPractical === undefined ? null : defaultHasPractical ? 1 : 0,
      isActive === undefined ? null : isActive ? 1 : 0,
      id,
      sid
    );
    res.json({ ok: true });
  }
);

curriculumAndTradesRouter.post(
  '/school/elective-groups',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const { academicYearId, educationSystem, tradeId, streamId, classId, nameEn, nameFr, minSelect, maxSelect } = req.body ?? {};
    if (!academicYearId || !nameEn) {
      res.status(400).json({ error: 'academicYearId and group nameEn are required.' });
      return;
    }
    const minS = Number(minSelect ?? 0);
    const maxS = Number(maxSelect ?? 1);
    if (maxS < minS || maxS < 1) {
      res.status(400).json({ error: 'maxSelect must be >= minSelect and at least 1.' });
      return;
    }
    const r = db
      .prepare(
        `INSERT INTO subject_elective_groups (
          school_id, academic_year_id, education_system, trade_id, stream_id, class_id, name_en, name_fr, min_select, max_select
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.effectiveSchoolId,
        Number(academicYearId),
        String(educationSystem || 'ANGLOPHONE').toUpperCase(),
        tradeId ? Number(tradeId) : null,
        streamId ? Number(streamId) : null,
        classId ? Number(classId) : null,
        String(nameEn).trim(),
        String(nameFr || nameEn).trim(),
        minS,
        maxS
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

curriculumAndTradesRouter.post(
  '/school/curriculum/versions',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const { academicYearId, title, notes, publishNow, copyFromYearId, copyFromVersionId } = req.body ?? {};
    if (!academicYearId || !title) {
      res.status(400).json({ error: 'academicYearId and title are required.' });
      return;
    }
    const targetYearId = Number(academicYearId);
    const maxVer = (
      db
        .prepare(`SELECT COALESCE(MAX(version), 0) AS v FROM curriculum_versions WHERE school_id = ? AND academic_year_id = ?`)
        .get(sid, targetYearId) as { v: number }
    ).v;
    const nextVer = maxVer + 1;

    const outcome = db.transaction(() => {
      const status = publishNow ? 'PUBLISHED' : 'DRAFT';
      if (publishNow) {
        db.prepare(
          `UPDATE curriculum_versions SET status = 'ARCHIVED' WHERE school_id = ? AND academic_year_id = ? AND status = 'PUBLISHED'`
        ).run(sid, targetYearId);
      }

      const ins = db
        .prepare(
          `INSERT INTO curriculum_versions (
            school_id, academic_year_id, version, title, status, copied_from_version_id, notes, published_at, published_by, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'PUBLISHED' THEN datetime('now') ELSE NULL END, CASE WHEN ? = 'PUBLISHED' THEN ? ELSE NULL END, ?)`
        )
        .run(
          sid,
          targetYearId,
          nextVer,
          String(title).trim(),
          status,
          copyFromVersionId ? Number(copyFromVersionId) : null,
          String(notes || '').trim(),
          status,
          status,
          req.user!.id,
          req.user!.id
        );
      const newVersionId = Number(ins.lastInsertRowid);

      let copiedAssignments = 0;
      if (copyFromYearId || copyFromVersionId) {
        const sourceRows = copyFromVersionId
          ? (db
              .prepare(`SELECT * FROM class_subject_assignments WHERE school_id = ? AND curriculum_version_id = ? AND is_active = 1`)
              .all(sid, Number(copyFromVersionId)) as Array<Record<string, unknown>>)
          : (db
              .prepare(`SELECT * FROM class_subject_assignments WHERE school_id = ? AND academic_year_id = ? AND is_active = 1`)
              .all(sid, Number(copyFromYearId)) as Array<Record<string, unknown>>);

        const copyStmt = db.prepare(
          `INSERT INTO class_subject_assignments (
            school_id, academic_year_id, curriculum_version_id, education_system, pathway_type,
            trade_id, stream_id, class_id, subject_id, is_compulsory, elective_group_id, prerequisite_subject_id,
            coefficient, credit_hours, ca_weight_pct, practical_weight_pct, exam_weight_pct,
            max_score, passing_mark, has_practical, exam_format, assessment_title, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        );

        for (const r of sourceRows) {
          copyStmt.run(
            sid,
            targetYearId,
            newVersionId,
            r.education_system,
            r.pathway_type,
            r.trade_id,
            r.stream_id,
            r.class_id,
            r.subject_id,
            r.is_compulsory,
            r.elective_group_id,
            r.prerequisite_subject_id,
            r.coefficient,
            r.credit_hours,
            r.ca_weight_pct,
            r.practical_weight_pct,
            r.exam_weight_pct,
            r.max_score,
            r.passing_mark,
            r.has_practical,
            r.exam_format,
            r.assessment_title
          );
          copiedAssignments += 1;
        }
      }

      logAudit({
        schoolId: sid,
        actorUserId: req.user!.id,
        entityType: 'curriculum_version',
        entityId: newVersionId,
        action: copyFromYearId || copyFromVersionId ? 'CURRICULUM_COPIED_AND_CREATED' : 'CURRICULUM_VERSION_CREATED',
        details: { version: nextVer, status, copiedAssignments },
        ipAddress: req.ip,
      });

      return { id: newVersionId, version: nextVer, status, copiedAssignments };
    })();

    res.status(201).json(outcome);
  }
);

curriculumAndTradesRouter.patch(
  '/school/curriculum/versions/:id/publish',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const id = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const ver = db.prepare(`SELECT * FROM curriculum_versions WHERE id = ? AND school_id = ?`).get(id, sid) as
      | { id: number; academic_year_id: number }
      | undefined;
    if (!ver) {
      res.status(404).json({ error: 'Curriculum version not found.' });
      return;
    }

    db.transaction(() => {
      db.prepare(
        `UPDATE curriculum_versions SET status = 'ARCHIVED' WHERE school_id = ? AND academic_year_id = ? AND status = 'PUBLISHED' AND id != ?`
      ).run(sid, ver.academic_year_id, id);
      db.prepare(
        `UPDATE curriculum_versions SET status = 'PUBLISHED', published_at = datetime('now'), published_by = ?, updated_at = datetime('now')
         WHERE id = ? AND school_id = ?`
      ).run(req.user!.id, id, sid);
    })();

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'curriculum_version',
      entityId: id,
      action: 'CURRICULUM_PUBLISHED',
      ipAddress: req.ip,
    });
    res.json({ ok: true, status: 'PUBLISHED' });
  }
);

// ---------------------------------------------------------------------------
// 5. CURRICULUM SUBJECT ASSIGNMENTS (TRADE / STREAM / SERIES / CLASS)
// ---------------------------------------------------------------------------

curriculumAndTradesRouter.post(
  '/school/curriculum/assignments',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const {
      academicYearId,
      curriculumVersionId,
      educationSystem,
      pathwayType,
      tradeId,
      streamId,
      classId,
      subjectId,
      isCompulsory,
      electiveGroupId,
      prerequisiteSubjectId,
      coefficient,
      creditHours,
      caWeightPct,
      practicalWeightPct,
      examWeightPct,
      passingMark,
      hasPractical,
      examFormat,
      assessmentTitle,
    } = req.body ?? {};

    if (!academicYearId || !subjectId) {
      res.status(400).json({ error: 'academicYearId and subjectId are required.' });
      return;
    }
    if (!tradeId && !streamId && !classId) {
      res.status(400).json({ error: 'Target a trade, stream/series, or specific class.' });
      return;
    }
    if (prerequisiteSubjectId && Number(prerequisiteSubjectId) === Number(subjectId)) {
      res.status(400).json({ error: 'A subject cannot list itself as a prerequisite.' });
      return;
    }

    const caW = Number(caWeightPct ?? 30);
    const pracW = Number(practicalWeightPct ?? (hasPractical ? 30 : 0));
    const examW = Number(examWeightPct ?? (100 - caW - pracW));
    if (Math.abs(caW + pracW + examW - 100) > 0.01) {
      res.status(400).json({ error: 'Assessment weights (CA % + Practical % + Written Exam %) must sum to 100.' });
      return;
    }

    // Conflict prevention: duplicate assignment in same exact scope
    const duplicate = db
      .prepare(
        `SELECT id FROM class_subject_assignments
         WHERE school_id = ? AND academic_year_id = ? AND subject_id = ? AND is_active = 1
           AND COALESCE(trade_id, 0) = ? AND COALESCE(stream_id, 0) = ? AND COALESCE(class_id, 0) = ?`
      )
      .get(
        sid,
        Number(academicYearId),
        Number(subjectId),
        tradeId ? Number(tradeId) : 0,
        streamId ? Number(streamId) : 0,
        classId ? Number(classId) : 0
      );
    if (duplicate) {
      res.status(409).json({ error: 'This subject is already assigned to the selected trade/stream/class scope.' });
      return;
    }

    const r = db
      .prepare(
        `INSERT INTO class_subject_assignments (
          school_id, academic_year_id, curriculum_version_id, education_system, pathway_type,
          trade_id, stream_id, class_id, subject_id, is_compulsory, elective_group_id, prerequisite_subject_id,
          coefficient, credit_hours, ca_weight_pct, practical_weight_pct, exam_weight_pct,
          passing_mark, has_practical, exam_format, assessment_title, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        sid,
        Number(academicYearId),
        curriculumVersionId ? Number(curriculumVersionId) : null,
        String(educationSystem || 'ANGLOPHONE').toUpperCase(),
        String(pathwayType || (tradeId ? 'TECHNICAL' : 'GENERAL')).toUpperCase(),
        tradeId ? Number(tradeId) : null,
        streamId ? Number(streamId) : null,
        classId ? Number(classId) : null,
        Number(subjectId),
        isCompulsory === false ? 0 : 1,
        electiveGroupId ? Number(electiveGroupId) : null,
        prerequisiteSubjectId ? Number(prerequisiteSubjectId) : null,
        Number(coefficient ?? 1),
        Number(creditHours ?? 2),
        caW,
        pracW,
        examW,
        Number(passingMark ?? 10),
        hasPractical || pracW > 0 ? 1 : 0,
        String(examFormat || (pracW > 0 ? 'WRITTEN_AND_PRACTICAL' : 'WRITTEN')).toUpperCase(),
        String(assessmentTitle || '').trim()
      );

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'curriculum_assignment',
      entityId: Number(r.lastInsertRowid),
      action: 'CURRICULUM_SUBJECT_ASSIGNED',
      details: { subjectId, tradeId, streamId, classId, coefficient, caW, pracW, examW },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

curriculumAndTradesRouter.patch(
  '/school/curriculum/assignments/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const id = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const existing = db.prepare(`SELECT * FROM class_subject_assignments WHERE id = ? AND school_id = ?`).get(id, sid);
    if (!existing) {
      res.status(404).json({ error: 'Curriculum assignment not found.' });
      return;
    }
    const {
      isCompulsory,
      electiveGroupId,
      coefficient,
      creditHours,
      caWeightPct,
      practicalWeightPct,
      examWeightPct,
      hasPractical,
      examFormat,
      isActive,
    } = req.body ?? {};

    if (caWeightPct !== undefined || practicalWeightPct !== undefined || examWeightPct !== undefined) {
      const ex = existing as { ca_weight_pct: number; practical_weight_pct: number; exam_weight_pct: number };
      const sum =
        Number(caWeightPct ?? ex.ca_weight_pct) +
        Number(practicalWeightPct ?? ex.practical_weight_pct) +
        Number(examWeightPct ?? ex.exam_weight_pct);
      if (Math.abs(sum - 100) > 0.01) {
        res.status(400).json({ error: 'CA % + Practical % + Exam % must total 100%.' });
        return;
      }
    }

    db.prepare(
      `UPDATE class_subject_assignments SET
        is_compulsory = COALESCE(?, is_compulsory),
        elective_group_id = ?,
        coefficient = COALESCE(?, coefficient),
        credit_hours = COALESCE(?, credit_hours),
        ca_weight_pct = COALESCE(?, ca_weight_pct),
        practical_weight_pct = COALESCE(?, practical_weight_pct),
        exam_weight_pct = COALESCE(?, exam_weight_pct),
        has_practical = COALESCE(?, has_practical),
        exam_format = COALESCE(?, exam_format),
        is_active = COALESCE(?, is_active)
       WHERE id = ? AND school_id = ?`
    ).run(
      isCompulsory === undefined ? null : isCompulsory ? 1 : 0,
      electiveGroupId !== undefined ? (electiveGroupId ? Number(electiveGroupId) : null) : (existing as { elective_group_id: number | null }).elective_group_id,
      coefficient !== undefined ? Number(coefficient) : null,
      creditHours !== undefined ? Number(creditHours) : null,
      caWeightPct !== undefined ? Number(caWeightPct) : null,
      practicalWeightPct !== undefined ? Number(practicalWeightPct) : null,
      examWeightPct !== undefined ? Number(examWeightPct) : null,
      hasPractical === undefined ? null : hasPractical ? 1 : 0,
      examFormat ? String(examFormat).toUpperCase() : null,
      isActive === undefined ? null : isActive ? 1 : 0,
      id,
      sid
    );
    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'curriculum_assignment',
      entityId: id,
      action: 'CURRICULUM_ASSIGNMENT_UPDATED',
      details: req.body ?? {},
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }
);

curriculumAndTradesRouter.delete(
  '/school/curriculum/assignments/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const id = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const del = db.prepare(`DELETE FROM class_subject_assignments WHERE id = ? AND school_id = ?`).run(id, sid);
    if (del.changes === 0) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }
    res.json({ ok: true });
  }
);

curriculumAndTradesRouter.get('/school/curriculum/preview', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const academicYearId = req.query.academicYearId ? Number(req.query.academicYearId) : 0;
  let targetYearId = academicYearId;
  if (!targetYearId) {
    const cur = db.prepare(`SELECT id FROM academic_years WHERE school_id = ? ORDER BY is_current DESC, start_date DESC LIMIT 1`).get(sid) as
      | { id: number }
      | undefined;
    if (!cur) {
      res.json({ subjects: [], compulsoryCount: 0, electiveCount: 0, totalCoefficient: 0 });
      return;
    }
    targetYearId = cur.id;
  }

  const subjects = resolveCurriculumForTarget({
    schoolId: sid,
    academicYearId: targetYearId,
    classId: req.query.classId ? Number(req.query.classId) : null,
    tradeId: req.query.tradeId ? Number(req.query.tradeId) : null,
    streamId: req.query.streamId ? Number(req.query.streamId) : null,
    educationSystem: req.query.educationSystem ? String(req.query.educationSystem).toUpperCase() : undefined,
    pathwayType: req.query.pathwayType ? String(req.query.pathwayType).toUpperCase() : undefined,
  });

  res.json({
    subjects,
    compulsoryCount: subjects.filter((s) => s.is_compulsory === 1).length,
    electiveCount: subjects.filter((s) => s.is_compulsory === 0).length,
    totalCoefficient: subjects.reduce((acc, s) => acc + Number(s.coefficient || 0), 0),
  });
});

curriculumAndTradesRouter.get('/school/curriculum/export', authenticate, requireSchoolContext, async (req, res) => {
  const sid = req.effectiveSchoolId!;
  const format = String(req.query.format || 'csv').toLowerCase();
  const school = db.prepare(`SELECT name FROM schools WHERE id = ?`).get(sid) as { name: string };
  const yearRow = db
    .prepare(`SELECT id, name FROM academic_years WHERE school_id = ? ORDER BY is_current DESC, start_date DESC LIMIT 1`)
    .get(sid) as { id: number; name: string } | undefined;

  const rows = db
    .prepare(
      `SELECT csa.*, s.code AS subject_code, s.name AS subject_name,
              tt.code AS trade_code, tt.name_en AS trade_name,
              es.code AS stream_code, es.name_en AS stream_name,
              c.name AS class_name
       FROM class_subject_assignments csa
       JOIN subjects s ON s.id = csa.subject_id
       LEFT JOIN technical_trades tt ON tt.id = csa.trade_id
       LEFT JOIN education_streams es ON es.id = csa.stream_id
       LEFT JOIN classes c ON c.id = csa.class_id
       WHERE csa.school_id = ? AND csa.is_active = 1
       ORDER BY csa.education_system ASC, csa.pathway_type ASC, s.name ASC`
    )
    .all(sid) as Array<Record<string, unknown>>;

  const formatted = rows.map((r) => {
    const scopeParts = [
      r.trade_code ? `Trade: ${r.trade_code} (${r.trade_name})` : '',
      r.stream_code ? `Stream: ${r.stream_code} (${r.stream_name})` : '',
      r.class_name ? `Class: ${r.class_name}` : '',
    ].filter(Boolean);
    return {
      scopeLabel: scopeParts.join(' / ') || 'General',
      systemCode: `${String(r.education_system || '')} · ${String(r.pathway_type || '')}`,
      subjectCode: String(r.subject_code),
      subjectName: String(r.subject_name),
      typeLabel: Number(r.is_compulsory) === 1 ? 'Compulsory' : 'Elective',
      coefficient: Number(r.coefficient || 1),
      weightsLabel: `CA ${r.ca_weight_pct}% / Prac ${r.practical_weight_pct}% / Exam ${r.exam_weight_pct}%`,
    };
  });

  if (format === 'pdf') {
    const pdfBuf = await generateCurriculumPdfBuffer({
      schoolName: school.name,
      academicYearName: yearRow?.name || 'All Years',
      title: 'Official Trades, Streams & Subject Curriculum',
      rows: formatted,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="krr-global-curriculum.pdf"');
    res.send(pdfBuf);
    return;
  }

  const csvHeader = ['Scope', 'System & Pathway', 'Subject Code', 'Subject Name', 'Requirement', 'Coefficient', 'Assessment Weights'];
  const csvRows = [
    csvHeader.join(','),
    ...formatted.map((r) =>
      [r.scopeLabel, r.systemCode, r.subjectCode, r.subjectName, r.typeLabel, r.coefficient, r.weightsLabel]
        .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
        .join(',')
    ),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="krr-global-curriculum.csv"');
  res.send('\uFEFF' + csvRows.join('\n'));
});

// ---------------------------------------------------------------------------
// 6. STUDENT SUBJECT ENROLMENTS, PRACTICAL ASSESSMENTS & REPORT CARDS
// ---------------------------------------------------------------------------

curriculumAndTradesRouter.get('/students/:id/subjects', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const studentId = Number(req.params.id);
  const student = db
    .prepare(
      `SELECT st.*, c.name AS class_name, tt.name_en AS trade_name, es.name_en AS stream_name
       FROM students st
       LEFT JOIN classes c ON c.id = st.class_id
       LEFT JOIN technical_trades tt ON tt.id = COALESCE(st.trade_id, c.trade_id)
       LEFT JOIN education_streams es ON es.id = COALESCE(st.stream_id, c.stream_id)
       WHERE st.id = ? AND st.school_id = ?`
    )
    .get(studentId, sid) as
    | {
        id: number;
        parent_id: number;
        user_id: number | null;
        class_id: number | null;
        academic_year_id: number | null;
        trade_id: number | null;
        stream_id: number | null;
        education_system: string;
        pathway_type: string;
      }
    | undefined;

  if (!student) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  if (req.user!.role === 'parent') {
    const parent = db.prepare(`SELECT id FROM parents WHERE school_id = ? AND user_id = ?`).get(sid, req.user!.id) as
      | { id: number }
      | undefined;
    if (!parent || parent.id !== student.parent_id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
  } else if (req.user!.role === 'student') {
    if (student.user_id !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
  } else if (req.user!.role === 'teacher') {
    const assigned = student.class_id
      ? db
          .prepare(
            `SELECT id FROM teacher_assignments WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND COALESCE(is_active, 1) = 1`
          )
          .get(sid, req.user!.id, student.class_id)
      : null;
    if (!assigned) {
      res.status(403).json({ error: 'Access denied to student outside assigned classes.' });
      return;
    }
  } else if (!['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const enrolled = db
    .prepare(
      `SELECT sse.*, s.name AS current_subject_name, s.code AS current_subject_code
       FROM student_subject_enrolments sse
       JOIN subjects s ON s.id = sse.subject_id
       WHERE sse.school_id = ? AND sse.student_id = ? AND sse.status = 'ACTIVE'
       ORDER BY sse.enrolment_type ASC, sse.subject_name_snapshot ASC`
    )
    .all(sid, studentId);

  const cls = student.class_id
    ? (db.prepare(`SELECT trade_id, stream_id, education_system, pathway_type FROM classes WHERE id = ?`).get(student.class_id) as
        | { trade_id: number | null; stream_id: number | null; education_system: string; pathway_type: string }
        | undefined)
    : undefined;

  const availableCurriculum =
    student.class_id && student.academic_year_id
      ? resolveCurriculumForTarget({
          schoolId: sid,
          academicYearId: student.academic_year_id,
          classId: student.class_id,
          tradeId: student.trade_id ?? cls?.trade_id ?? null,
          streamId: student.stream_id ?? cls?.stream_id ?? null,
          educationSystem: student.education_system || cls?.education_system,
          pathwayType: student.pathway_type || cls?.pathway_type,
        })
      : [];

  res.json({ student, enrolled, availableCurriculum });
});

curriculumAndTradesRouter.put(
  '/students/:id/subjects',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer', 'parent'),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const studentId = Number(req.params.id);
    const { selectedElectiveIds } = req.body ?? {};
    if (!Array.isArray(selectedElectiveIds)) {
      res.status(400).json({ error: 'selectedElectiveIds array is required.' });
      return;
    }

    const student = db
      .prepare(`SELECT * FROM students WHERE id = ? AND school_id = ?`)
      .get(studentId, sid) as
      | {
          id: number;
          parent_id: number;
          class_id: number | null;
          academic_year_id: number | null;
          trade_id: number | null;
          stream_id: number | null;
          education_system: string;
          pathway_type: string;
        }
      | undefined;

    if (!student || !student.class_id || !student.academic_year_id) {
      res.status(404).json({ error: 'Enrolled student with assigned class/year not found.' });
      return;
    }

    if (req.user!.role === 'parent') {
      const parent = db.prepare(`SELECT id FROM parents WHERE school_id = ? AND user_id = ?`).get(sid, req.user!.id) as
        | { id: number }
        | undefined;
      if (!parent || parent.id !== student.parent_id) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
    }

    const cls = db
      .prepare(`SELECT trade_id, stream_id, education_system, pathway_type FROM classes WHERE id = ?`)
      .get(student.class_id) as { trade_id: number | null; stream_id: number | null; education_system: string; pathway_type: string };
    const effectiveTradeId = student.trade_id ?? cls.trade_id ?? null;
    const effectiveStreamId = student.stream_id ?? cls.stream_id ?? null;

    const curriculum = resolveCurriculumForTarget({
      schoolId: sid,
      academicYearId: student.academic_year_id,
      classId: student.class_id,
      tradeId: effectiveTradeId,
      streamId: effectiveStreamId,
      educationSystem: student.education_system || cls.education_system,
      pathwayType: student.pathway_type || cls.pathway_type,
    });

    const chosenIds = selectedElectiveIds.map(Number).filter((n) => !Number.isNaN(n));
    const optionalSubjectIds = new Set(curriculum.filter((c) => c.is_compulsory === 0).map((c) => c.subject_id));
    for (const id of chosenIds) {
      if (!optionalSubjectIds.has(id)) {
        res.status(400).json({ error: `Subject #${id} is not an eligible elective for this student's trade/stream.` });
        return;
      }
    }

    if (effectiveStreamId) {
      const stream = db
        .prepare(`SELECT min_electives, max_electives FROM education_streams WHERE id = ? AND school_id = ?`)
        .get(effectiveStreamId, sid) as { min_electives: number; max_electives: number } | undefined;
      if (stream) {
        if (chosenIds.length < stream.min_electives || chosenIds.length > stream.max_electives) {
          res.status(400).json({
            error: `This stream/series requires between ${stream.min_electives} and ${stream.max_electives} elective subject(s).`,
          });
          return;
        }
      }
    }

    const out = db.transaction(() => {
      // Mark dropped electives that have no recorded grades yet
      const existingElectives = db
        .prepare(
          `SELECT subject_id FROM student_subject_enrolments
           WHERE school_id = ? AND student_id = ? AND academic_year_id = ? AND enrolment_type = 'ELECTIVE' AND status = 'ACTIVE'`
        )
        .all(sid, studentId, student.academic_year_id!) as Array<{ subject_id: number }>;

      for (const ex of existingElectives) {
        if (!chosenIds.includes(ex.subject_id)) {
          const hasResult = db
            .prepare(`SELECT id FROM academic_results WHERE school_id = ? AND student_id = ? AND academic_year_id = ? AND subject_id = ?`)
            .get(sid, studentId, student.academic_year_id!, ex.subject_id);
          if (hasResult) {
            throw new Error('CANNOT_DROP_GRADED_SUBJECT');
          }
          db.prepare(
            `UPDATE student_subject_enrolments SET status = 'DROPPED'
             WHERE school_id = ? AND student_id = ? AND academic_year_id = ? AND subject_id = ?`
          ).run(sid, studentId, student.academic_year_id!, ex.subject_id);
        }
      }

      return enrolStudentIntoCurriculumSubjects({
        schoolId: sid,
        studentId,
        academicYearId: student.academic_year_id!,
        classId: student.class_id!,
        tradeId: effectiveTradeId,
        streamId: effectiveStreamId,
        educationSystem: student.education_system || cls.education_system,
        pathwayType: student.pathway_type || cls.pathway_type,
        selectedElectiveIds: chosenIds,
      });
    })();

    if (out.rejectedReason) {
      res.status(400).json({ error: out.rejectedReason });
      return;
    }

    res.json({ ok: true, enrolledSubjects: out.enrolledSubjects });
  }
);

curriculumAndTradesRouter.post(
  '/practical-assessments',
  authenticate,
  requireSchoolContext,
  requireRoles(...TEACHING_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const { studentId, subjectId, term, assessmentTitle, maxScore, score, remarks } = req.body ?? {};
    if (!studentId || !subjectId || !assessmentTitle || score === undefined) {
      res.status(400).json({ error: 'studentId, subjectId, assessmentTitle, and score are required.' });
      return;
    }
    const student = db.prepare(`SELECT id, class_id, academic_year_id FROM students WHERE id = ? AND school_id = ?`).get(Number(studentId), sid) as
      | { id: number; class_id: number; academic_year_id: number }
      | undefined;
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    if (req.user!.role === 'teacher') {
      const assigned = db
        .prepare(
          `SELECT id FROM teacher_assignments WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND subject_id = ?`
        )
        .get(sid, req.user!.id, student.class_id, Number(subjectId));
      if (!assigned) {
        res.status(403).json({ error: 'Teachers can only record practical assessments for assigned classes and subjects.' });
        return;
      }
    }

    const r = db
      .prepare(
        `INSERT INTO practical_assessments (
          school_id, student_id, academic_year_id, class_id, subject_id, term, assessment_title, max_score, score, remarks, assessed_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        sid,
        student.id,
        student.academic_year_id,
        student.class_id,
        Number(subjectId),
        String(term || 'Term 1').trim(),
        String(assessmentTitle).trim(),
        Number(maxScore ?? 20),
        Number(score),
        String(remarks || '').trim(),
        req.user!.id
      );

    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

curriculumAndTradesRouter.get('/students/:id/report-card', authenticate, requireSchoolContext, async (req, res) => {
  const sid = req.effectiveSchoolId!;
  const studentId = Number(req.params.id);
  const term = String(req.query.term || 'Term 1').trim();
  const format = String(req.query.format || 'json').toLowerCase();

  const student = db
    .prepare(
      `SELECT st.*, c.name AS class_name, ay.name AS academic_year_name,
              tt.code AS trade_code, tt.name_en AS trade_name,
              es.code AS stream_code, es.name_en AS stream_name,
              sc.name AS school_name, sc.slogan AS school_slogan, sc.phone AS school_phone,
              sc.email AS school_email, sc.city AS school_city,
              sc.authorized_signatory_name, sc.authorized_signatory_title
       FROM students st
       JOIN schools sc ON sc.id = st.school_id
       LEFT JOIN classes c ON c.id = st.class_id
       LEFT JOIN academic_years ay ON ay.id = st.academic_year_id
       LEFT JOIN technical_trades tt ON tt.id = COALESCE(st.trade_id, c.trade_id)
       LEFT JOIN education_streams es ON es.id = COALESCE(st.stream_id, c.stream_id)
       WHERE st.id = ? AND st.school_id = ?`
    )
    .get(studentId, sid) as Record<string, unknown> | undefined;

  if (!student) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  if (req.user!.role === 'parent') {
    const parent = db.prepare(`SELECT id FROM parents WHERE school_id = ? AND user_id = ?`).get(sid, req.user!.id) as
      | { id: number }
      | undefined;
    if (!parent || parent.id !== student.parent_id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
  } else if (req.user!.role === 'student') {
    if (student.user_id !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
  } else if (req.user!.role === 'teacher') {
    const assigned = student.class_id
      ? db
          .prepare(
            `SELECT id FROM teacher_assignments WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND COALESCE(is_active, 1) = 1`
          )
          .get(sid, req.user!.id, student.class_id)
      : null;
    if (!assigned) {
      res.status(403).json({ error: 'Access denied to student outside assigned classes.' });
      return;
    }
  } else if (!['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const onlyPublished = req.user!.role === 'parent' || req.user!.role === 'student';

  const enrolments = db
    .prepare(
      `SELECT sse.*, s.name AS live_subject_name, s.code AS live_subject_code
       FROM student_subject_enrolments sse
       JOIN subjects s ON s.id = sse.subject_id
       WHERE sse.school_id = ? AND sse.student_id = ? AND sse.status = 'ACTIVE'
       ORDER BY sse.enrolment_type ASC, sse.subject_name_snapshot ASC`
    )
    .all(sid, studentId) as Array<Record<string, unknown>>;

  const results = db
    .prepare(
      `SELECT ar.*, s.name AS live_subject_name, s.code AS live_subject_code, s.coefficient AS live_coef
       FROM academic_results ar
       JOIN subjects s ON s.id = ar.subject_id
       WHERE ar.school_id = ? AND ar.student_id = ? AND ar.term = ? ${onlyPublished ? "AND (ar.is_published = 1 OR ar.submission_status = 'PUBLISHED')" : ''}`
    )
    .all(sid, studentId, term) as Array<Record<string, unknown>>;

  const resultBySubj = new Map<number, Record<string, unknown>>();
  for (const r of results) {
    resultBySubj.set(Number(r.subject_id), r);
  }

  const rows: Array<{
    subjectId: number;
    subjectCode: string;
    subjectName: string;
    enrolmentType: string;
    coefficient: number;
    caScore: number;
    classTestScore: number;
    assignmentScore: number;
    practicalScore: number;
    examScore: number;
    totalScore: number;
    maxScore: number;
    percentage: number;
    weightedScore: number;
    gradeLetter: string;
    remarks: string;
    submissionStatus: string;
    hasPractical: boolean;
    hasResult: boolean;
  }> = [];

  const seen = new Set<number>();
  for (const e of enrolments) {
    const subjId = Number(e.subject_id);
    seen.add(subjId);
    const resRow = resultBySubj.get(subjId);
    const coef = Number(resRow?.coefficient_snapshot ?? e.coefficient_snapshot ?? 1);
    const maxScore = Number(resRow?.max_score ?? 20) || 20;
    const totalScore = Number(resRow?.total_score ?? 0);
    const percentage = resRow
      ? Number(resRow.percentage ?? Number(((totalScore / maxScore) * 100).toFixed(1)))
      : 0;
    const weightedScore = Number(resRow?.weighted_score ?? Number((totalScore * coef).toFixed(2)));
    rows.push({
      subjectId: subjId,
      subjectCode: String(e.subject_code_snapshot || e.live_subject_code),
      subjectName: String(resRow?.subject_name_snapshot || e.subject_name_snapshot || e.live_subject_name),
      enrolmentType: String(e.enrolment_type || 'COMPULSORY'),
      coefficient: coef,
      caScore: Number(resRow?.ca_score ?? 0),
      classTestScore: Number(resRow?.class_test_score ?? 0),
      assignmentScore: Number(resRow?.assignment_score ?? 0),
      practicalScore: Number(resRow?.practical_score ?? 0),
      examScore: Number(resRow?.exam_score ?? 0),
      totalScore,
      maxScore,
      percentage,
      weightedScore,
      gradeLetter: String(resRow?.grade_letter || (resRow ? '' : 'PENDING')),
      remarks: String(resRow?.remarks || ''),
      submissionStatus: String(resRow?.submission_status || (resRow?.is_published ? 'PUBLISHED' : 'DRAFT')),
      hasPractical: Boolean(e.has_practical),
      hasResult: Boolean(resRow),
    });
  }

  for (const r of results) {
    const subjId = Number(r.subject_id);
    if (seen.has(subjId)) continue;
    const coef = Number(r.coefficient_snapshot || r.live_coef || 1);
    const maxScore = Number(r.max_score ?? 20) || 20;
    const totalScore = Number(r.total_score || 0);
    const percentage = Number(r.percentage ?? Number(((totalScore / maxScore) * 100).toFixed(1)));
    rows.push({
      subjectId: subjId,
      subjectCode: String(r.live_subject_code),
      subjectName: String(r.subject_name_snapshot || r.live_subject_name),
      enrolmentType: 'RECORDED',
      coefficient: coef,
      caScore: Number(r.ca_score ?? 0),
      classTestScore: Number(r.class_test_score ?? 0),
      assignmentScore: Number(r.assignment_score ?? 0),
      practicalScore: Number(r.practical_score ?? 0),
      examScore: Number(r.exam_score ?? 0),
      totalScore,
      maxScore,
      percentage,
      weightedScore: Number(r.weighted_score || Number((totalScore * coef).toFixed(2))),
      gradeLetter: String(r.grade_letter || ''),
      remarks: String(r.remarks || ''),
      submissionStatus: String(r.submission_status || (r.is_published ? 'PUBLISHED' : 'DRAFT')),
      hasPractical: Number(r.practical_score || 0) > 0,
      hasResult: true,
    });
  }

  const gradedRows = rows.filter((r) => r.hasResult);
  const totalCoefficient = gradedRows.reduce((s, r) => s + r.coefficient, 0);
  const totalWeighted = gradedRows.reduce((s, r) => s + r.weightedScore, 0);
  const weightedAverage = totalCoefficient > 0 ? Number((totalWeighted / totalCoefficient).toFixed(2)) : 0;

  const tradeOrStreamLabel = [
    student.trade_code ? `${student.trade_code} — ${student.trade_name}` : '',
    student.stream_code ? `${student.stream_code} — ${student.stream_name}` : '',
  ]
    .filter(Boolean)
    .join(' / ');

  const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
  const scannerCfg = getOrInitScannerConfig(sid);
  const rcRecord = upsertOfficialReportCardRecord({
    schoolId: sid,
    studentId,
    academicYearId: student.academic_year_id ? Number(student.academic_year_id) : null,
    classId: student.class_id ? Number(student.class_id) : null,
    term,
    weightedAverage,
    totalCoefficient,
    rows,
    actorUserId: req.user?.id ?? null,
    baseUrl,
  });

  const activeSig = db
    .prepare(
      `SELECT admin_full_name, official_designation
       FROM administrator_signatures
       WHERE school_id = ? AND is_active = 1
       ORDER BY version DESC LIMIT 1`
    )
    .get(sid) as { admin_full_name?: string; official_designation?: string } | undefined;

  const schoolContact = [student.school_city, student.school_phone, student.school_email].filter(Boolean).join(' · ');

  if (format === 'pdf') {
    const pdfBuf = await generateReportCardPdfBuffer({
      schoolName: String(student.school_name),
      schoolSlogan: String(student.school_slogan || ''),
      schoolContact,
      signatoryName: String(activeSig?.admin_full_name || student.authorized_signatory_name || 'School Principal'),
      signatoryTitle: String(activeSig?.official_designation || student.authorized_signatory_title || 'Authorized Academic Signatory'),
      studentName: String(student.full_name),
      studentRegNo: String(student.student_reg_no),
      className: String(student.class_name || 'Unassigned'),
      academicYearName: String(student.academic_year_name || ''),
      tradeOrStreamLabel,
      term,
      weightedAverage,
      totalCoefficient,
      verificationCode: rcRecord?.verificationCode,
      qrPayload: rcRecord?.qrPayload,
      snapshotHash: rcRecord?.snapshotHash,
      issuerDeclaration: scannerCfg.issuer_declaration,
      rows,
    });

    if (rcRecord) {
      const docSha = crypto.createHash('sha256').update(pdfBuf).digest('hex');
      db.prepare(`UPDATE report_card_records SET document_sha256 = ? WHERE id = ?`).run(docSha, rcRecord.recordId);
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="report-card-${student.student_reg_no}.pdf"`);
    res.send(pdfBuf);
    return;
  }

  res.json({
    student,
    term,
    tradeOrStreamLabel,
    totalCoefficient,
    weightedAverage,
    verificationCode: rcRecord?.verificationCode || null,
    verificationStatus: rcRecord?.status || null,
    snapshotHash: rcRecord?.snapshotHash || null,
    subjects: rows,
  });
});
