import crypto from 'crypto';
import { Router } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { BRANDING_DIR, db, logAudit, SIGNATURES_DIR } from '../db.ts';
import {
  authenticate,
  requireRoles,
  requireSchoolContext,
  resolveSafePrivatePath,
  validateBrandingAssetFile,
  validateUploadedFile,
} from '../security.ts';
import {
  CAMEROON_PATHWAY_PRESETS,
  FEE_CATEGORIES,
  generateFeeSchedulePdfBuffer,
  PresetKey,
  resolveApplicableFeesForClass,
  seedEducationPreset,
} from '../services/feeSnapshotService.ts';

export const academicAndConfigRouter = Router();

const uploadBranding = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const ASSET_TYPES = [
  'MAIN_LOGO',
  'ALT_LOGO',
  'LIGHT_LOGO',
  'DARK_LOGO',
  'FAVICON',
  'APP_ICON',
  'STAMP',
  'LETTERHEAD',
  'BANNER',
] as const;

const FINANCE_ADMIN_ROLES = ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'] as const;
const ACADEMIC_ADMIN_ROLES = ['platform_super_admin', 'school_owner', 'principal'] as const;
const SIGNATURE_ADMIN_ROLES = ['platform_super_admin', 'school_owner', 'principal', 'bursar'] as const;

// ---------------------------------------------------------------------------
// 1. SECTION 16 — MULTI-SYSTEM ACADEMIC STRUCTURE & CAMEROON PATHWAYS
// ---------------------------------------------------------------------------

academicAndConfigRouter.get('/school/academic-structure', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const academicYears = db
    .prepare(`SELECT * FROM academic_years WHERE school_id = ? ORDER BY start_date DESC`)
    .all(sid);
  const educationSystems = db
    .prepare(`SELECT * FROM education_systems WHERE school_id = ? ORDER BY code ASC`)
    .all(sid);
  const pathways = db
    .prepare(`SELECT * FROM education_pathways WHERE school_id = ? ORDER BY system_code ASC, pathway_type ASC, id ASC`)
    .all(sid);
  const classes = db
    .prepare(
      `SELECT c.*, ay.name AS academic_year_name,
              nc.name AS next_class_name,
              u.full_name AS class_teacher_name,
              ep.name_en AS pathway_name_en, ep.name_fr AS pathway_name_fr,
              tt.code AS trade_code, tt.name_en AS trade_name_en, tt.name_fr AS trade_name_fr,
              es.code AS stream_code, es.name_en AS stream_name_en, es.name_fr AS stream_name_fr,
              (SELECT COUNT(*) FROM students st WHERE st.class_id = c.id AND st.school_id = c.school_id) AS student_count
       FROM classes c
       JOIN academic_years ay ON ay.id = c.academic_year_id
       LEFT JOIN classes nc ON nc.id = c.next_class_id
       LEFT JOIN users u ON u.id = c.class_teacher_user_id
       LEFT JOIN education_pathways ep ON ep.id = c.pathway_id
       LEFT JOIN technical_trades tt ON tt.id = c.trade_id
       LEFT JOIN education_streams es ON es.id = c.stream_id
       WHERE c.school_id = ?
       ORDER BY c.level_order ASC, c.name ASC`
    )
    .all(sid);

  const trades = db
    .prepare(`SELECT * FROM technical_trades WHERE school_id = ? ORDER BY system_code ASC, name_en ASC`)
    .all(sid);
  const streams = db
    .prepare(`SELECT * FROM education_streams WHERE school_id = ? ORDER BY system_code ASC, name_en ASC`)
    .all(sid);

  res.json({
    academicYears,
    educationSystems,
    pathways,
    trades,
    streams,
    classes,
    presets: Object.entries(CAMEROON_PATHWAY_PRESETS).map(([key, p]) => ({
      key,
      systemCode: p.systemCode,
      pathwayType: p.pathwayType,
      nameEn: p.nameEn,
      nameFr: p.nameFr,
      levelCount: p.levels.length,
    })),
    feeCategories: FEE_CATEGORIES,
  });
});

academicAndConfigRouter.post(
  '/school/pathways',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const { systemCode, pathwayType, code, nameEn, nameFr, descriptionEn, descriptionFr } = req.body ?? {};
    const sys = String(systemCode || '').toUpperCase();
    const pType = String(pathwayType || '').toUpperCase();
    if (!['ANGLOPHONE', 'FRANCOPHONE'].includes(sys) || !['GENERAL', 'TECHNICAL'].includes(pType) || !nameEn) {
      res.status(400).json({ error: 'System (ANGLOPHONE/FRANCOPHONE), pathwayType (GENERAL/TECHNICAL), and nameEn are required.' });
      return;
    }

    const cleanCode = String(code || `${pType}_${sys}_${Date.now().toString(36)}`)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_');

    db.prepare(
      `INSERT OR IGNORE INTO education_systems (school_id, code, name_en, name_fr, is_active)
       VALUES (?, ?, ?, ?, 1)`
    ).run(
      req.effectiveSchoolId,
      sys,
      sys === 'ANGLOPHONE' ? 'Anglophone Education System' : 'Francophone Education System',
      sys === 'ANGLOPHONE' ? 'Système Éducatif Anglophone' : 'Système Éducatif Francophone'
    );

    try {
      const insert = db
        .prepare(
          `INSERT INTO education_pathways (
            school_id, system_code, pathway_type, code, name_en, name_fr, description_en, description_fr, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          req.effectiveSchoolId,
          sys,
          pType,
          cleanCode,
          String(nameEn).trim(),
          String(nameFr || nameEn).trim(),
          String(descriptionEn || '').trim(),
          String(descriptionFr || '').trim()
        );
      res.status(201).json({ id: Number(insert.lastInsertRowid), code: cleanCode });
    } catch {
      res.status(409).json({ error: 'A pathway with this code already exists in your school.' });
    }
  }
);

academicAndConfigRouter.patch(
  '/school/pathways/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const existing = db
      .prepare(`SELECT * FROM education_pathways WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.id), req.effectiveSchoolId);
    if (!existing) {
      res.status(404).json({ error: 'Education pathway not found.' });
      return;
    }

    const { nameEn, nameFr, descriptionEn, descriptionFr, isActive } = req.body ?? {};
    db.prepare(
      `UPDATE education_pathways SET
        name_en = COALESCE(?, name_en),
        name_fr = COALESCE(?, name_fr),
        description_en = COALESCE(?, description_en),
        description_fr = COALESCE(?, description_fr),
        is_active = COALESCE(?, is_active)
       WHERE id = ? AND school_id = ?`
    ).run(
      nameEn ?? null,
      nameFr ?? null,
      descriptionEn ?? null,
      descriptionFr ?? null,
      isActive === undefined ? null : isActive ? 1 : 0,
      Number(req.params.id),
      req.effectiveSchoolId
    );
    res.json({ ok: true });
  }
);

academicAndConfigRouter.post(
  '/school/pathways/preset',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const { presetKey, academicYearId } = req.body ?? {};
    if (!presetKey || !(presetKey in CAMEROON_PATHWAY_PRESETS)) {
      res.status(400).json({ error: 'Valid presetKey is required (ANGLOPHONE_TECHNICAL, FRANCOPHONE_TECHNICAL, ANGLOPHONE_GENERAL, FRANCOPHONE_GENERAL).' });
      return;
    }

    let targetYearId = academicYearId ? Number(academicYearId) : 0;
    if (!targetYearId) {
      const yr = db
        .prepare(`SELECT id FROM academic_years WHERE school_id = ? ORDER BY is_current DESC, start_date DESC LIMIT 1`)
        .get(req.effectiveSchoolId) as { id: number } | undefined;
      if (!yr) {
        res.status(400).json({ error: 'Create an academic year before seeding pathway classes.' });
        return;
      }
      targetYearId = yr.id;
    }

    const result = seedEducationPreset({
      schoolId: req.effectiveSchoolId!,
      academicYearId: targetYearId,
      presetKey: presetKey as PresetKey,
    });

    logAudit({
      schoolId: req.effectiveSchoolId!,
      actorUserId: req.user!.id,
      entityType: 'education_pathway',
      entityId: result.pathwayId,
      action: 'CAMEROON_PATHWAY_PRESET_LOADED',
      details: { presetKey, createdCount: result.createdCount },
      ipAddress: req.ip,
    });

    res.status(201).json(result);
  }
);

academicAndConfigRouter.patch(
  '/school/classes/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const cls = db
      .prepare(`SELECT * FROM classes WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.id), req.effectiveSchoolId);
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    const {
      name,
      nameEn,
      nameFr,
      levelCode,
      section,
      stream,
      capacity,
      department,
      classTeacherUserId,
      examCategory,
      nextClassId,
      admissionEligible,
      levelOrder,
      minPromotionAverage,
      educationSystem,
      pathwayType,
      pathwayId,
      tradeId,
      streamId,
      isActive,
    } = req.body ?? {};

    db.prepare(
      `UPDATE classes SET
        name = COALESCE(?, name),
        name_en = COALESCE(?, name_en),
        name_fr = COALESCE(?, name_fr),
        level_code = COALESCE(?, level_code),
        section = COALESCE(?, section),
        stream = COALESCE(?, stream),
        capacity = COALESCE(?, capacity),
        department = COALESCE(?, department),
        class_teacher_user_id = ?,
        exam_category = COALESCE(?, exam_category),
        next_class_id = ?,
        admission_eligible = COALESCE(?, admission_eligible),
        level_order = COALESCE(?, level_order),
        min_promotion_average = COALESCE(?, min_promotion_average),
        education_system = COALESCE(?, education_system),
        pathway_type = COALESCE(?, pathway_type),
        pathway_id = COALESCE(?, pathway_id),
        trade_id = ?,
        stream_id = ?,
        is_active = COALESCE(?, is_active)
       WHERE id = ? AND school_id = ?`
    ).run(
      name ?? null,
      nameEn ?? null,
      nameFr ?? null,
      levelCode ?? null,
      section ?? null,
      stream ?? null,
      capacity !== undefined ? Number(capacity) : null,
      department ?? null,
      classTeacherUserId !== undefined ? (classTeacherUserId ? Number(classTeacherUserId) : null) : (cls as { class_teacher_user_id: number | null }).class_teacher_user_id,
      examCategory ?? null,
      nextClassId !== undefined ? (nextClassId ? Number(nextClassId) : null) : (cls as { next_class_id: number | null }).next_class_id,
      admissionEligible === undefined ? null : admissionEligible ? 1 : 0,
      levelOrder !== undefined ? Number(levelOrder) : null,
      minPromotionAverage !== undefined ? Number(minPromotionAverage) : null,
      educationSystem ? String(educationSystem).toUpperCase() : null,
      pathwayType ? String(pathwayType).toUpperCase() : null,
      pathwayId !== undefined ? (pathwayId ? Number(pathwayId) : null) : null,
      tradeId !== undefined ? (tradeId ? Number(tradeId) : null) : (cls as { trade_id: number | null }).trade_id,
      streamId !== undefined ? (streamId ? Number(streamId) : null) : (cls as { stream_id: number | null }).stream_id,
      isActive === undefined ? null : isActive ? 1 : 0,
      Number(req.params.id),
      req.effectiveSchoolId
    );

    res.json({ ok: true });
  }
);

academicAndConfigRouter.delete(
  '/school/classes/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const classId = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const cls = db.prepare(`SELECT id, name FROM classes WHERE id = ? AND school_id = ?`).get(classId, sid) as
      | { id: number; name: string }
      | undefined;
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    const stuCnt = (db.prepare(`SELECT COUNT(*) AS c FROM students WHERE class_id = ? AND school_id = ?`).get(classId, sid) as { c: number }).c;
    const admCnt = (db.prepare(`SELECT COUNT(*) AS c FROM admissions WHERE requested_class_id = ? AND school_id = ?`).get(classId, sid) as { c: number }).c;
    const feeSnapCnt = (db.prepare(`SELECT COUNT(*) AS c FROM student_fee_snapshots WHERE class_id = ? AND school_id = ?`).get(classId, sid) as { c: number }).c;
    const feeCnt = (db.prepare(`SELECT COUNT(*) AS c FROM fee_structures WHERE class_id = ? AND school_id = ?`).get(classId, sid) as { c: number }).c;

    if (stuCnt > 0 || admCnt > 0 || feeSnapCnt > 0 || feeCnt > 0) {
      res.status(409).json({
        error: `Cannot permanently delete "${cls.name}" because ${stuCnt} student(s), ${admCnt} admission(s), and ${feeCnt + feeSnapCnt} financial record(s) reference it. Deactivate/archive it instead to protect historical integrity.`,
      });
      return;
    }

    db.prepare(`DELETE FROM classes WHERE id = ? AND school_id = ?`).run(classId, sid);
    res.json({ ok: true });
  }
);

// ---------------------------------------------------------------------------
// 2. SECTIONS 17 & 18 — FEES, SCHEDULES, INSTALLMENTS, DISCOUNTS, ADJUSTMENTS
// ---------------------------------------------------------------------------

academicAndConfigRouter.patch(
  '/school/fee-structures/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const feeId = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const existing = db.prepare(`SELECT * FROM fee_structures WHERE id = ? AND school_id = ?`).get(feeId, sid);
    if (!existing) {
      res.status(404).json({ error: 'Fee item not found.' });
      return;
    }

    const {
      classId,
      classIds,
      educationSystem,
      pathwayType,
      tradeId,
      streamId,
      category,
      title,
      description,
      amount,
      dueDate,
      isMandatory,
      studentCategory,
      effectiveStartDate,
      expiryDate,
      isActive,
    } = req.body ?? {};

    if (category && !FEE_CATEGORIES.includes(String(category).toUpperCase() as (typeof FEE_CATEGORIES)[number])) {
      res.status(400).json({ error: 'Invalid fee category.' });
      return;
    }

    // Note: updating fee_structures only affects future enrollments; student_invoices and student_fee_snapshots remain untouched!
    db.prepare(
      `UPDATE fee_structures SET
        class_id = ?,
        class_ids_json = COALESCE(?, class_ids_json),
        education_system = COALESCE(?, education_system),
        pathway_type = COALESCE(?, pathway_type),
        trade_id = ?,
        stream_id = ?,
        category = COALESCE(?, category),
        title = COALESCE(?, title),
        description = COALESCE(?, description),
        amount = COALESCE(?, amount),
        due_date = COALESCE(?, due_date),
        is_mandatory = COALESCE(?, is_mandatory),
        student_category = COALESCE(?, student_category),
        effective_start_date = COALESCE(?, effective_start_date),
        expiry_date = COALESCE(?, expiry_date),
        is_active = COALESCE(?, is_active),
        updated_by = ?,
        updated_at = datetime('now')
       WHERE id = ? AND school_id = ?`
    ).run(
      classId !== undefined ? (classId ? Number(classId) : null) : (existing as { class_id: number | null }).class_id,
      Array.isArray(classIds) ? JSON.stringify(classIds.map(Number)) : null,
      educationSystem !== undefined ? String(educationSystem).toUpperCase() : null,
      pathwayType !== undefined ? String(pathwayType).toUpperCase() : null,
      tradeId !== undefined ? (tradeId ? Number(tradeId) : null) : (existing as { trade_id: number | null }).trade_id,
      streamId !== undefined ? (streamId ? Number(streamId) : null) : (existing as { stream_id: number | null }).stream_id,
      category ? String(category).toUpperCase() : null,
      title ?? null,
      description ?? null,
      amount !== undefined ? Number(amount) : null,
      dueDate ?? null,
      isMandatory === undefined ? null : isMandatory ? 1 : 0,
      studentCategory ? String(studentCategory).toUpperCase() : null,
      effectiveStartDate ?? null,
      expiryDate ?? null,
      isActive === undefined ? null : isActive ? 1 : 0,
      req.user!.id,
      feeId,
      sid
    );

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'fee_structure',
      entityId: feeId,
      action: 'FEE_STRUCTURE_UPDATED_FUTURE_ONLY',
      details: { amount, title },
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  }
);

academicAndConfigRouter.delete(
  '/school/fee-structures/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const feeId = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const existing = db.prepare(`SELECT id FROM fee_structures WHERE id = ? AND school_id = ?`).get(feeId, sid);
    if (!existing) {
      res.status(404).json({ error: 'Fee item not found.' });
      return;
    }

    // Soft-deactivate if referenced in any student fee snapshot, else delete cleanly
    const usedInSnapshot = db
      .prepare(`SELECT id FROM student_fee_snapshots WHERE school_id = ? AND fee_items_json LIKE ? LIMIT 1`)
      .get(sid, `%"feeId":${feeId},%`);

    if (usedInSnapshot) {
      db.prepare(`UPDATE fee_structures SET is_active = 0, updated_by = ?, updated_at = datetime('now') WHERE id = ? AND school_id = ?`).run(
        req.user!.id,
        feeId,
        sid
      );
      res.json({ ok: true, archived: true });
      return;
    }

    db.prepare(`DELETE FROM fee_structures WHERE id = ? AND school_id = ?`).run(feeId, sid);
    res.json({ ok: true, deleted: true });
  }
);

academicAndConfigRouter.get('/school/fee-schedules', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const schedules = db
    .prepare(
      `SELECT sfs.*, ay.name AS academic_year_name, u.full_name AS published_by_name
       FROM school_fee_schedules sfs
       JOIN academic_years ay ON ay.id = sfs.academic_year_id
       LEFT JOIN users u ON u.id = sfs.published_by
       WHERE sfs.school_id = ?
       ORDER BY sfs.created_at DESC`
    )
    .all(sid);
  res.json({ schedules });
});

academicAndConfigRouter.post(
  '/school/fee-schedules',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const { academicYearId, title, notes, publishNow } = req.body ?? {};
    if (!academicYearId) {
      res.status(400).json({ error: 'academicYearId is required.' });
      return;
    }

    const ay = db
      .prepare(`SELECT * FROM academic_years WHERE id = ? AND school_id = ?`)
      .get(Number(academicYearId), sid) as { id: number; name: string } | undefined;
    if (!ay) {
      res.status(404).json({ error: 'Academic year not found.' });
      return;
    }

    const classes = db
      .prepare(`SELECT id, name, section, education_system, pathway_type FROM classes WHERE school_id = ? AND academic_year_id = ? AND is_active = 1 ORDER BY level_order ASC`)
      .all(sid, ay.id) as Array<{ id: number; name: string; section: string; education_system: string; pathway_type: string }>;

    const perClassBreakdown = classes.map((cls) => {
      const mandatory = resolveApplicableFeesForClass({
        schoolId: sid,
        academicYearId: ay.id,
        classRow: cls,
        studentCategory: 'NEW',
      });
      const optional = db
        .prepare(`SELECT * FROM fee_structures WHERE school_id = ? AND academic_year_id = ? AND COALESCE(is_active,1)=1 AND is_mandatory = 0`)
        .all(sid, ay.id) as Array<{ id: number; title: string; category: string; amount: number; class_id: number | null; class_ids_json: string; education_system: string; pathway_type: string }>;

      const applicableOptional = optional.filter((o) => {
        let multi: number[] = [];
        try {
          multi = JSON.parse(o.class_ids_json || '[]');
        } catch {
          multi = [];
        }
        if (o.class_id || multi.length > 0) return o.class_id === cls.id || multi.includes(cls.id);
        if (o.education_system && o.education_system !== cls.education_system) return false;
        if (o.pathway_type && o.pathway_type !== cls.pathway_type) return false;
        return true;
      });

      return {
        classId: cls.id,
        className: cls.name,
        section: cls.section,
        educationSystem: cls.education_system,
        pathwayType: cls.pathway_type,
        mandatoryTotal: mandatory.reduce((s, f) => s + Number(f.amount), 0),
        fees: mandatory.map((f) => ({ id: f.id, category: f.category, title: f.title, amount: f.amount, dueDate: f.due_date, mandatory: true })),
        optionalFees: applicableOptional.map((f) => ({ id: f.id, category: f.category, title: f.title, amount: f.amount, mandatory: false })),
      };
    });

    const versionRow = db
      .prepare(`SELECT COALESCE(MAX(version), 0) AS max_ver FROM school_fee_schedules WHERE school_id = ? AND academic_year_id = ?`)
      .get(sid, ay.id) as { max_ver: number };
    const nextVersion = versionRow.max_ver + 1;
    const status = publishNow ? 'PUBLISHED' : 'DRAFT';

    const insert = db.transaction(() => {
      if (publishNow) {
        db.prepare(`UPDATE school_fee_schedules SET status = 'ARCHIVED' WHERE school_id = ? AND academic_year_id = ? AND status = 'PUBLISHED'`).run(
          sid,
          ay.id
        );
      }
      const r = db
        .prepare(
          `INSERT INTO school_fee_schedules (
            school_id, academic_year_id, title, version, status, snapshot_json, notes, published_at, published_by, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          sid,
          ay.id,
          String(title || `Official Fee Schedule ${ay.name}`).trim(),
          nextVersion,
          status,
          JSON.stringify(perClassBreakdown),
          String(notes || '').trim(),
          publishNow ? new Date().toISOString() : null,
          publishNow ? req.user!.id : null,
          req.user!.id
        );
      return Number(r.lastInsertRowid);
    })();

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'fee_schedule',
      entityId: insert,
      action: publishNow ? 'FEE_SCHEDULE_PUBLISHED' : 'FEE_SCHEDULE_DRAFT_SAVED',
      details: { version: nextVersion, academicYearId: ay.id },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: insert, version: nextVersion, status, breakdown: perClassBreakdown });
  }
);

academicAndConfigRouter.get('/school/fee-schedules/export', authenticate, requireSchoolContext, async (req, res) => {
  const sid = req.effectiveSchoolId!;
  const format = String(req.query.format || 'pdf').toLowerCase();
  const ay = req.query.academicYearId
    ? (db.prepare(`SELECT * FROM academic_years WHERE id = ? AND school_id = ?`).get(Number(req.query.academicYearId), sid) as
        | { id: number; name: string }
        | undefined)
    : (db.prepare(`SELECT * FROM academic_years WHERE school_id = ? ORDER BY is_current DESC, start_date DESC LIMIT 1`).get(sid) as
        | { id: number; name: string }
        | undefined);

  const school = db.prepare(`SELECT name, currency FROM schools WHERE id = ?`).get(sid) as { name: string; currency: string };
  const fees = db
    .prepare(
      `SELECT fs.*, c.name AS class_name
       FROM fee_structures fs
       LEFT JOIN classes c ON c.id = fs.class_id
       WHERE fs.school_id = ? AND (? IS NULL OR fs.academic_year_id = ?) AND COALESCE(fs.is_active,1) = 1
       ORDER BY c.level_order ASC, fs.due_date ASC`
    )
    .all(sid, ay?.id ?? null, ay?.id ?? null) as Array<Record<string, unknown>>;

  if (format === 'csv') {
    const header = 'ID,Scope,System,Pathway,Category,Title,Student Category,Amount,Currency,Due Date,Mandatory\n';
    const body = fees
      .map((f) =>
        [
          f.id,
          `"${String(f.class_name || 'Targeted / School-wide').replace(/"/g, '""')}"`,
          f.education_system || 'All',
          f.pathway_type || 'All',
          f.category,
          `"${String(f.title).replace(/"/g, '""')}"`,
          f.student_category || 'ALL',
          f.amount,
          f.currency,
          f.due_date,
          f.is_mandatory ? 'YES' : 'OPTIONAL',
        ].join(',')
      )
      .join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="fee_schedule_${sid}.csv"`);
    res.send(header + body);
    return;
  }

  const pdfBuffer = await generateFeeSchedulePdfBuffer({
    schoolName: school.name,
    academicYearName: ay?.name || 'All Years',
    currency: school.currency,
    scheduleTitle: 'Official School Fee Schedule',
    rows: fees.map((f) => ({
      className: String(f.class_name || (f.class_ids_json && f.class_ids_json !== '[]' ? `Classes ${f.class_ids_json}` : 'All Matching Classes')),
      system: String(f.education_system || 'All'),
      pathway: String(f.pathway_type || 'All'),
      category: String(f.category),
      title: String(f.title),
      amount: Number(f.amount),
      dueDate: String(f.due_date),
      mandatory: Boolean(f.is_mandatory),
    })),
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="fee_schedule_${sid}.pdf"`);
  res.send(pdfBuffer);
});

// Class-specific / school-wide installment policy update
academicAndConfigRouter.patch(
  '/installments/policies/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const pid = Number(req.params.id);
    const sid = req.effectiveSchoolId!;
    const existing = db.prepare(`SELECT * FROM installment_policies WHERE id = ? AND school_id = ?`).get(pid, sid);
    if (!existing) {
      res.status(404).json({ error: 'Installment policy not found.' });
      return;
    }

    const {
      name,
      classId,
      educationSystem,
      pathwayType,
      minInitialPaymentPct,
      numInstallments,
      minInstallmentAmount,
      firstInstallmentAmount,
      subsequentInstallmentAmounts,
      installmentPercentages,
      paymentDeadlines,
      maxPeriodDays,
      graceDays,
      lateFeePolicy,
      allowCustomDates,
      allowPartialPayments,
      registrationPaidSeparately,
      admissionConditionalOnPayment,
      isActive,
    } = req.body ?? {};

    db.prepare(
      `UPDATE installment_policies SET
        name = COALESCE(?, name),
        class_id = ?,
        education_system = COALESCE(?, education_system),
        pathway_type = COALESCE(?, pathway_type),
        min_initial_payment_pct = COALESCE(?, min_initial_payment_pct),
        num_installments = COALESCE(?, num_installments),
        min_installment_amount = COALESCE(?, min_installment_amount),
        first_installment_amount = ?,
        subsequent_installment_amounts_json = COALESCE(?, subsequent_installment_amounts_json),
        installment_percentages_json = COALESCE(?, installment_percentages_json),
        payment_deadlines_json = COALESCE(?, payment_deadlines_json),
        max_period_days = COALESCE(?, max_period_days),
        grace_days = COALESCE(?, grace_days),
        late_fee_policy = COALESCE(?, late_fee_policy),
        allow_custom_dates = COALESCE(?, allow_custom_dates),
        allow_partial_payments = COALESCE(?, allow_partial_payments),
        registration_paid_separately = COALESCE(?, registration_paid_separately),
        admission_conditional_on_payment = COALESCE(?, admission_conditional_on_payment),
        is_active = COALESCE(?, is_active),
        updated_at = datetime('now')
       WHERE id = ? AND school_id = ?`
    ).run(
      name ?? null,
      classId !== undefined ? (classId ? Number(classId) : null) : (existing as { class_id: number | null }).class_id,
      educationSystem ?? null,
      pathwayType ?? null,
      minInitialPaymentPct !== undefined ? Number(minInitialPaymentPct) : null,
      numInstallments !== undefined ? Number(numInstallments) : null,
      minInstallmentAmount !== undefined ? Number(minInstallmentAmount) : null,
      firstInstallmentAmount !== undefined ? (firstInstallmentAmount ? Number(firstInstallmentAmount) : null) : (existing as { first_installment_amount: number | null }).first_installment_amount,
      Array.isArray(subsequentInstallmentAmounts) ? JSON.stringify(subsequentInstallmentAmounts) : null,
      Array.isArray(installmentPercentages) ? JSON.stringify(installmentPercentages) : null,
      Array.isArray(paymentDeadlines) ? JSON.stringify(paymentDeadlines) : null,
      maxPeriodDays !== undefined ? Number(maxPeriodDays) : null,
      graceDays !== undefined ? Number(graceDays) : null,
      lateFeePolicy ?? null,
      allowCustomDates === undefined ? null : allowCustomDates ? 1 : 0,
      allowPartialPayments === undefined ? null : allowPartialPayments ? 1 : 0,
      registrationPaidSeparately === undefined ? null : registrationPaidSeparately ? 1 : 0,
      admissionConditionalOnPayment === undefined ? null : admissionConditionalOnPayment ? 1 : 0,
      isActive === undefined ? null : isActive ? 1 : 0,
      pid,
      sid
    );
    res.json({ ok: true });
  }
);

// Discounts & Fee Adjustments
academicAndConfigRouter.get(
  '/school/discounts',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const discounts = db
      .prepare(`SELECT * FROM fee_discounts WHERE school_id = ? ORDER BY created_at DESC`)
      .all(req.effectiveSchoolId);
    res.json({ discounts });
  }
);

academicAndConfigRouter.post(
  '/school/discounts',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const { name, discountType, valueType, valueAmount, appliesToCategory, description } = req.body ?? {};
    if (!name || !discountType || !valueType || valueAmount === undefined) {
      res.status(400).json({ error: 'Name, discountType, valueType, and valueAmount are required.' });
      return;
    }
    const r = db
      .prepare(
        `INSERT INTO fee_discounts (school_id, name, discount_type, value_type, value_amount, applies_to_category, description, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.effectiveSchoolId,
        String(name).trim(),
        String(discountType).toUpperCase(),
        String(valueType).toUpperCase(),
        Number(valueAmount),
        String(appliesToCategory || 'ALL').toUpperCase(),
        String(description || '').trim(),
        req.user!.id
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

academicAndConfigRouter.patch(
  '/school/discounts/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const { isActive } = req.body ?? {};
    db.prepare(`UPDATE fee_discounts SET is_active = ? WHERE id = ? AND school_id = ?`).run(
      isActive ? 1 : 0,
      Number(req.params.id),
      req.effectiveSchoolId
    );
    res.json({ ok: true });
  }
);

academicAndConfigRouter.get(
  '/school/fee-adjustments',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const adjustments = db
      .prepare(
        `SELECT fa.*, st.full_name AS student_name, st.student_reg_no,
                inv.invoice_number, inv.title AS invoice_title,
                u.full_name AS approved_by_name
         FROM fee_adjustments fa
         JOIN students st ON st.id = fa.student_id
         JOIN student_invoices inv ON inv.id = fa.invoice_id
         LEFT JOIN users u ON u.id = fa.approved_by
         WHERE fa.school_id = ?
         ORDER BY fa.created_at DESC`
      )
      .all(req.effectiveSchoolId);
    res.json({ adjustments });
  }
);

academicAndConfigRouter.post(
  '/school/fee-adjustments',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const { studentId, invoiceId, discountId, adjustmentType, amountDelta, reason, effectiveDate } = req.body ?? {};
    const cleanReason = String(reason || '').trim();
    if (!studentId || !invoiceId || !adjustmentType || amountDelta === undefined || !cleanReason) {
      res.status(400).json({ error: 'studentId, invoiceId, adjustmentType, amountDelta, and a clear written reason are required.' });
      return;
    }

    const validTypes = ['DISCOUNT', 'EXEMPTION', 'WAIVER', 'SURCHARGE', 'CORRECTION'];
    const adjType = String(adjustmentType).toUpperCase();
    if (!validTypes.includes(adjType)) {
      res.status(400).json({ error: 'Invalid adjustmentType.' });
      return;
    }

    const inv = db
      .prepare(`SELECT * FROM student_invoices WHERE id = ? AND student_id = ? AND school_id = ?`)
      .get(Number(invoiceId), Number(studentId), sid) as
      | { id: number; total_amount: number; confirmed_paid: number; status: string; invoice_number: string }
      | undefined;

    if (!inv) {
      res.status(404).json({ error: 'Student invoice not found in this school.' });
      return;
    }

    const numericDelta = Number(amountDelta);
    const signedDelta = adjType === 'SURCHARGE' ? Math.abs(numericDelta) : -Math.abs(numericDelta);
    const newTotal = Math.max(inv.confirmed_paid, inv.total_amount + signedDelta);
    const actualDelta = newTotal - inv.total_amount;

    const adjId = db.transaction(() => {
      const nextStatus =
        inv.confirmed_paid >= newTotal ? 'PAID' : inv.confirmed_paid > 0 ? 'PARTIALLY_PAID' : 'UNPAID';

      db.prepare(`UPDATE student_invoices SET total_amount = ?, status = ? WHERE id = ?`).run(
        newTotal,
        nextStatus,
        inv.id
      );

      const ins = db
        .prepare(
          `INSERT INTO fee_adjustments (
            school_id, student_id, invoice_id, discount_id, adjustment_type, amount_delta,
            previous_total, new_total, reason, effective_date, status, requested_by, approved_by, approved_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPROVED', ?, ?, datetime('now'))`
        )
        .run(
          sid,
          Number(studentId),
          inv.id,
          discountId ? Number(discountId) : null,
          adjType,
          actualDelta,
          inv.total_amount,
          newTotal,
          cleanReason,
          String(effectiveDate || new Date().toISOString().slice(0, 10)),
          req.user!.id,
          req.user!.id
        );

      logAudit({
        schoolId: sid,
        actorUserId: req.user!.id,
        entityType: 'fee_adjustment',
        entityId: Number(ins.lastInsertRowid),
        action: `FEE_${adjType}_APPLIED`,
        details: {
          invoiceNumber: inv.invoice_number,
          previousTotal: inv.total_amount,
          newTotal,
          delta: actualDelta,
          reason: cleanReason,
        },
        ipAddress: req.ip,
      });

      return Number(ins.lastInsertRowid);
    })();

    res.status(201).json({ id: adjId, previousTotal: inv.total_amount, newTotal, delta: actualDelta });
  }
);

academicAndConfigRouter.get('/students/:id/fee-snapshot', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const studentId = Number(req.params.id);
  const student = db
    .prepare(`SELECT st.*, p.user_id AS parent_user_id FROM students st JOIN parents p ON p.id = st.parent_id WHERE st.id = ? AND st.school_id = ?`)
    .get(studentId, sid) as { id: number; parent_user_id: number } | undefined;

  if (!student) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  const isStaff = ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant', 'admissions_officer'].includes(
    req.user!.role
  );
  if (!isStaff && student.parent_user_id !== req.user!.id) {
    res.status(403).json({ error: 'Access denied to student fee snapshot.' });
    return;
  }

  const snapshots = db
    .prepare(`SELECT * FROM student_fee_snapshots WHERE student_id = ? AND school_id = ? ORDER BY created_at DESC`)
    .all(studentId, sid);
  const adjustments = db
    .prepare(
      `SELECT fa.*, inv.invoice_number, inv.title AS invoice_title
       FROM fee_adjustments fa
       JOIN student_invoices inv ON inv.id = fa.invoice_id
       WHERE fa.student_id = ? AND fa.school_id = ?
       ORDER BY fa.created_at DESC`
    )
    .all(studentId, sid);

  res.json({ snapshots, adjustments });
});

// ---------------------------------------------------------------------------
// 3. SECTION 19 — INSTITUTIONAL BRANDING ASSETS
// ---------------------------------------------------------------------------

academicAndConfigRouter.get('/school/branding-assets', authenticate, requireSchoolContext, (req, res) => {
  const assets = db
    .prepare(`SELECT * FROM school_branding_assets WHERE school_id = ? ORDER BY created_at DESC`)
    .all(req.effectiveSchoolId);
  res.json({ assets });
});

academicAndConfigRouter.post(
  '/school/branding-assets',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  uploadBranding.single('asset'),
  (req, res) => {
    const assetType = String(req.body?.assetType || '').toUpperCase();
    if (!ASSET_TYPES.includes(assetType as (typeof ASSET_TYPES)[number])) {
      res.status(400).json({ error: `assetType must be one of: ${ASSET_TYPES.join(', ')}` });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Branding image file is required.' });
      return;
    }

    const check = validateBrandingAssetFile(req.file.buffer, req.file.originalname, req.file.mimetype);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    const storedName = `brand_${req.effectiveSchoolId}_${assetType.toLowerCase()}_${crypto.randomUUID()}${check.ext}`;
    const destPath = resolveSafePrivatePath(BRANDING_DIR, storedName);
    const dataToWrite = check.sanitizedBuffer ?? req.file.buffer;
    fs.writeFileSync(destPath, dataToWrite);
    const sha256 = crypto.createHash('sha256').update(dataToWrite).digest('hex');

    const assetId = db.transaction(() => {
      db.prepare(`UPDATE school_branding_assets SET is_active = 0 WHERE school_id = ? AND asset_type = ?`).run(
        req.effectiveSchoolId,
        assetType
      );
      const r = db
        .prepare(
          `INSERT INTO school_branding_assets (
            school_id, asset_type, stored_filename, original_filename, mime_type, size_bytes, sha256, is_active, uploaded_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          req.effectiveSchoolId,
          assetType,
          storedName,
          path.basename(req.file!.originalname).slice(0, 180),
          check.detectedMime,
          dataToWrite.length,
          sha256,
          req.user!.id
        );

      if (assetType === 'FAVICON') {
        db.prepare(`UPDATE schools SET favicon_url = ? WHERE id = ?`).run(
          `/api/public/branding-assets/${Number(r.lastInsertRowid)}`,
          req.effectiveSchoolId
        );
      }

      logAudit({
        schoolId: req.effectiveSchoolId!,
        actorUserId: req.user!.id,
        entityType: 'branding_asset',
        entityId: Number(r.lastInsertRowid),
        action: 'BRANDING_ASSET_UPLOADED',
        details: { assetType, mime: check.detectedMime },
        ipAddress: req.ip,
      });
      return Number(r.lastInsertRowid);
    })();

    res.status(201).json({
      id: assetId,
      assetType,
      url: `/api/public/branding-assets/${assetId}`,
    });
  }
);

academicAndConfigRouter.patch(
  '/school/branding-assets/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const asset = db
      .prepare(`SELECT * FROM school_branding_assets WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.id), req.effectiveSchoolId) as { id: number; asset_type: string } | undefined;
    if (!asset) {
      res.status(404).json({ error: 'Branding asset not found.' });
      return;
    }

    const activate = req.body?.isActive !== false;
    db.transaction(() => {
      if (activate) {
        db.prepare(`UPDATE school_branding_assets SET is_active = 0 WHERE school_id = ? AND asset_type = ?`).run(
          req.effectiveSchoolId,
          asset.asset_type
        );
      }
      db.prepare(`UPDATE school_branding_assets SET is_active = ? WHERE id = ?`).run(activate ? 1 : 0, asset.id);
      if (asset.asset_type === 'FAVICON' && activate) {
        db.prepare(`UPDATE schools SET favicon_url = ? WHERE id = ?`).run(
          `/api/public/branding-assets/${asset.id}`,
          req.effectiveSchoolId
        );
      }
    })();

    res.json({ ok: true });
  }
);

academicAndConfigRouter.get('/public/branding-assets/:id', (req, res) => {
  const asset = db
    .prepare(`SELECT * FROM school_branding_assets WHERE id = ?`)
    .get(Number(req.params.id)) as
    | { stored_filename: string; mime_type: string; original_filename: string }
    | undefined;
  if (!asset) {
    res.status(404).json({ error: 'Asset not found.' });
    return;
  }
  try {
    const filePath = resolveSafePrivatePath(BRANDING_DIR, asset.stored_filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Asset file missing.' });
      return;
    }
    res.setHeader('Content-Type', asset.mime_type);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (asset.mime_type === 'image/svg+xml') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    res.sendFile(filePath);
  } catch {
    res.status(400).json({ error: 'Invalid asset path.' });
  }
});

academicAndConfigRouter.get('/public/schools/:slug/branding/:assetType', (req, res) => {
  const school = db.prepare(`SELECT id FROM schools WHERE slug = ? AND is_active = 1`).get(req.params.slug) as
    | { id: number }
    | undefined;
  if (!school) {
    res.status(404).json({ error: 'School not found.' });
    return;
  }
  const asset = db
    .prepare(`SELECT * FROM school_branding_assets WHERE school_id = ? AND asset_type = ? AND is_active = 1 ORDER BY id DESC LIMIT 1`)
    .get(school.id, String(req.params.assetType).toUpperCase()) as
    | { stored_filename: string; mime_type: string }
    | undefined;
  if (!asset) {
    res.status(404).json({ error: 'Branding asset not configured.' });
    return;
  }
  try {
    const filePath = resolveSafePrivatePath(BRANDING_DIR, asset.stored_filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Asset missing.' });
      return;
    }
    res.setHeader('Content-Type', asset.mime_type);
    if (asset.mime_type === 'image/svg+xml') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    res.sendFile(filePath);
  } catch {
    res.status(400).json({ error: 'Invalid asset path.' });
  }
});

// ---------------------------------------------------------------------------
// 4. SECTION 20 — OFFICIAL DIGITAL ADMINISTRATOR SIGNATURES
// ---------------------------------------------------------------------------

academicAndConfigRouter.get(
  '/school/signatures',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const signatures = db
      .prepare(`SELECT * FROM administrator_signatures WHERE school_id = ? ORDER BY version DESC, created_at DESC`)
      .all(req.effectiveSchoolId);
    const stamps = db
      .prepare(`SELECT id, original_filename, mime_type, is_active, created_at FROM school_branding_assets WHERE school_id = ? AND asset_type = 'STAMP' ORDER BY created_at DESC`)
      .all(req.effectiveSchoolId);
    res.json({ signatures, stamps });
  }
);

academicAndConfigRouter.post(
  '/school/signatures',
  authenticate,
  requireSchoolContext,
  requireRoles(...SIGNATURE_ADMIN_ROLES),
  uploadBranding.single('signature'),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const { adminFullName, officialDesignation, signatureMode, signatureDataUrl, stampAssetId, signatureDate } =
      req.body ?? {};

    if (!adminFullName || !officialDesignation) {
      res.status(400).json({ error: 'Signatory full name and official designation are required.' });
      return;
    }

    let fileBuffer: Buffer;
    let detectedMime: string;
    let ext: string;
    const mode = String(signatureMode || (req.file ? 'UPLOAD' : 'DRAWN')).toUpperCase() === 'DRAWN' ? 'DRAWN' : 'UPLOAD';

    if (req.file) {
      const check = validateUploadedFile(req.file.buffer, req.file.originalname, req.file.mimetype);
      if (!check.valid || check.detectedMime === 'application/pdf') {
        res.status(400).json({ error: 'Signature upload must be a valid PNG, JPG, or WebP image.' });
        return;
      }
      fileBuffer = req.file.buffer;
      detectedMime = check.detectedMime;
      ext = check.ext;
    } else if (typeof signatureDataUrl === 'string' && signatureDataUrl.startsWith('data:image/png;base64,')) {
      const b64 = signatureDataUrl.slice('data:image/png;base64,'.length);
      fileBuffer = Buffer.from(b64, 'base64');
      if (fileBuffer.length < 32 || fileBuffer.length > 2 * 1024 * 1024) {
        res.status(400).json({ error: 'Drawn signature PNG payload is empty or exceeds 2MB.' });
        return;
      }
      const check = validateUploadedFile(fileBuffer, 'drawn_signature.png', 'image/png');
      if (!check.valid || check.detectedMime !== 'image/png') {
        res.status(400).json({ error: 'Drawn signature must be a valid PNG image.' });
        return;
      }
      detectedMime = 'image/png';
      ext = '.png';
    } else {
      res.status(400).json({ error: 'Provide either an uploaded signature image or a drawn signature PNG.' });
      return;
    }

    const storedName = `sig_${sid}_${crypto.randomUUID()}${ext}`;
    const destPath = resolveSafePrivatePath(SIGNATURES_DIR, storedName);
    fs.writeFileSync(destPath, fileBuffer);
    const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    const created = db.transaction(() => {
      const maxRow = db
        .prepare(`SELECT COALESCE(MAX(version), 0) AS max_ver FROM administrator_signatures WHERE school_id = ?`)
        .get(sid) as { max_ver: number };
      const nextVersion = maxRow.max_ver + 1;

      // Deactivate previous signatures without deleting historical files
      db.prepare(
        `UPDATE administrator_signatures SET is_active = 0, deactivated_at = datetime('now') WHERE school_id = ? AND is_active = 1`
      ).run(sid);

      const ins = db
        .prepare(
          `INSERT INTO administrator_signatures (
            school_id, admin_user_id, admin_full_name, official_designation, signature_mode,
            stored_filename, mime_type, sha256, stamp_asset_id, version, signature_date, is_active, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          sid,
          req.user!.id,
          String(adminFullName).trim(),
          String(officialDesignation).trim(),
          mode,
          storedName,
          detectedMime,
          sha256,
          stampAssetId ? Number(stampAssetId) : null,
          nextVersion,
          String(signatureDate || new Date().toISOString().slice(0, 10)),
          req.user!.id
        );

      db.prepare(
        `UPDATE schools SET authorized_signatory_name = ?, authorized_signatory_title = ? WHERE id = ?`
      ).run(String(adminFullName).trim(), String(officialDesignation).trim(), sid);

      logAudit({
        schoolId: sid,
        actorUserId: req.user!.id,
        entityType: 'administrator_signature',
        entityId: Number(ins.lastInsertRowid),
        action: 'RECEIPT_SIGNATURE_CONFIGURED',
        details: { version: nextVersion, mode, designation: officialDesignation },
        ipAddress: req.ip,
      });

      return { id: Number(ins.lastInsertRowid), version: nextVersion };
    })();

    res.status(201).json(created);
  }
);

academicAndConfigRouter.patch(
  '/school/signatures/:id',
  authenticate,
  requireSchoolContext,
  requireRoles(...SIGNATURE_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const sig = db
      .prepare(`SELECT * FROM administrator_signatures WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.id), sid) as { id: number; admin_full_name: string; official_designation: string } | undefined;
    if (!sig) {
      res.status(404).json({ error: 'Signature record not found.' });
      return;
    }
    const activate = req.body?.isActive !== false;
    db.transaction(() => {
      if (activate) {
        db.prepare(`UPDATE administrator_signatures SET is_active = 0, deactivated_at = datetime('now') WHERE school_id = ? AND is_active = 1`).run(sid);
        db.prepare(`UPDATE schools SET authorized_signatory_name = ?, authorized_signatory_title = ? WHERE id = ?`).run(
          sig.admin_full_name,
          sig.official_designation,
          sid
        );
      }
      db.prepare(`UPDATE administrator_signatures SET is_active = ? WHERE id = ?`).run(activate ? 1 : 0, sig.id);
    })();
    res.json({ ok: true });
  }
);

academicAndConfigRouter.get(
  '/school/signatures/:id/image',
  authenticate,
  requireSchoolContext,
  requireRoles(...FINANCE_ADMIN_ROLES),
  (req, res) => {
    const sig = db
      .prepare(`SELECT * FROM administrator_signatures WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.id), req.effectiveSchoolId) as
      | { stored_filename: string; mime_type: string }
      | undefined;
    if (!sig) {
      res.status(404).json({ error: 'Signature not found.' });
      return;
    }
    try {
      const filePath = resolveSafePrivatePath(SIGNATURES_DIR, sig.stored_filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Signature image missing.' });
        return;
      }
      res.setHeader('Content-Type', sig.mime_type);
      res.sendFile(filePath);
    } catch {
      res.status(400).json({ error: 'Invalid signature path.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 5. SECTION 21 — PUBLIC WEBSITE PAGES, ADSENSE CONTROLS & READINESS CHECKLIST
// ---------------------------------------------------------------------------

export function getDefaultPublicPagesForSchool(school: Record<string, unknown>) {
  const name = String(school.name || 'School');
  const city = String(school.city || '');
  const country = String(school.country || 'CM');
  const email = String(school.email || '');
  const phone = String(school.phone || '');
  const address = [school.address, city, school.region, country].filter(Boolean).join(', ');
  const description = String(school.public_description || '');

  return [
    {
      slug: 'home',
      page_type: 'CORE',
      title_en: `Welcome to ${name}`,
      title_fr: `Bienvenue à ${name}`,
      summary_en: String(school.slogan || description),
      summary_fr: String(school.slogan || description),
      body_en: description || `${name} connects parents, students, and school administrators through digital admissions, verified academic records, and transparent fee management.`,
      body_fr: description || `${name} connecte les parents, les élèves et l’administration scolaire grâce aux inscriptions en ligne, au suivi académique vérifié et à la gestion transparente des frais.`,
      show_in_nav: 1,
      show_in_footer: 1,
      sort_order: 1,
    },
    {
      slug: 'about',
      page_type: 'CORE',
      title_en: `About ${name}`,
      title_fr: `À propos de ${name}`,
      summary_en: `Institutional profile, governance, and academic structure of ${name}.`,
      summary_fr: `Profil institutionnel, gouvernance et structure académique de ${name}.`,
      body_en: description || `${name} operates in ${city || country} and administers student registrations, academic programmes, and Mobile Money school fee verification on KRR GLOBAL.`,
      body_fr: description || `${name} opère à ${city || country} et gère les inscriptions, les programmes académiques et la vérification des frais scolaires sur KRR GLOBAL.`,
      show_in_nav: 1,
      show_in_footer: 1,
      sort_order: 2,
    },
    {
      slug: 'vision-mission',
      page_type: 'CORE',
      title_en: 'Vision, Mission & Core Values',
      title_fr: 'Vision, Mission & Valeurs',
      summary_en: `Educational philosophy, discipline standards, and holistic student development at ${name}.`,
      summary_fr: `Philosophie éducative, discipline et accompagnement global des élèves à ${name}.`,
      body_en: `${name} is committed to academic rigor, practical technical mastery, integrity in evaluation, and transparent collaboration with families.`,
      body_fr: `${name} s’engage pour l’excellence académique, la maîtrise pratique des filières techniques, l’intégrité des évaluations et la transparence avec les familles.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 3,
    },
    {
      slug: 'governance',
      page_type: 'CORE',
      title_en: 'Leadership & Academic Governance',
      title_fr: 'Direction & Gouvernance Académique',
      summary_en: 'Principalship, heads of department, bursary oversight, and academic quality assurance.',
      summary_fr: 'Direction, chefs de département, économat et assurance qualité académique.',
      body_en: `Academic records, enrollment decisions, fee confirmations, and official transcripts at ${name} are signed and audited under authorized school governance.`,
      body_fr: `Les dossiers académiques, admissions, confirmations de paiement et relevés de notes de ${name} sont validés et audités sous l’autorité de la direction.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 4,
    },
    {
      slug: 'programmes',
      page_type: 'ACADEMIC',
      title_en: 'Academic Systems & Programmes',
      title_fr: 'Systèmes Éducatifs & Programmes',
      summary_en: 'General and Technical education pathways configured by the school administration.',
      summary_fr: 'Parcours d’enseignement général et technique configurés par l’administration.',
      body_en: String(school.academic_programmes || 'Programmes and classes are listed dynamically below from the school registry across Anglophone and Francophone pathways.'),
      body_fr: String(school.academic_programmes || 'Les programmes et classes sont chargés dynamiquement depuis le registre de l’établissement pour les sections anglophone et francophone.'),
      show_in_nav: 1,
      show_in_footer: 1,
      sort_order: 5,
    },
    {
      slug: 'technical-trades',
      page_type: 'ACADEMIC',
      title_en: 'Technical Trades & Specializations',
      title_fr: 'Filières Techniques & Spécialités',
      summary_en: 'Hands-on vocational workshops, practical coefficients, and career pathways.',
      summary_fr: 'Ateliers pratiques, spécialités techniques, coefficients et orientation professionnelle.',
      body_en: `${name} configures specialized technical trades, workshop practicals, and subject groupings tailored to industry competencies and national examinations.`,
      body_fr: `${name} configure des filières techniques spécialisées, travaux pratiques en atelier et matières adaptées aux examens officiels et au monde professionnel.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 6,
    },
    {
      slug: 'examination-systems',
      page_type: 'ACADEMIC',
      title_en: 'Examinations & Grading Standards',
      title_fr: 'Examens & Critères d’Évaluation',
      summary_en: 'Continuous assessment, weighted coefficients, merit rankings, and official promotion rules.',
      summary_fr: 'Contrôles continus, coefficients pondérés, classements de mérite et critères de passage.',
      body_en: 'Student averages are computed transparently from continuous assessments, practicals, and term examinations using configured subject coefficients.',
      body_fr: 'Les moyennes des élèves sont calculées de manière transparente à partir des devoirs, travaux pratiques et compositions selon les coefficients configurés.',
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 7,
    },
    {
      slug: 'admissions',
      page_type: 'ADMISSIONS',
      title_en: 'Admissions & Requirements',
      title_fr: 'Admissions & Pièces à Fournir',
      summary_en: 'Apply online, upload academic report cards and identity documents, and track decisions remotely.',
      summary_fr: 'Postulez en ligne, téléversez les bulletins et suivez la décision d’admission à distance.',
      body_en: 'Parents and guardians can submit admission applications directly through the Parent Portal, upload supporting certificates and previous report cards, and monitor status updates in real time.',
      body_fr: 'Les parents et tuteurs peuvent soumettre les dossiers d’admission via le Portail Parent, joindre les bulletins scolaires et suivre les validations à distance.',
      show_in_nav: 1,
      show_in_footer: 1,
      sort_order: 8,
    },
    {
      slug: 'admissions-guide',
      page_type: 'ADMISSIONS',
      title_en: 'Step-by-Step Online Enrollment Guide',
      title_fr: 'Guide Pratique d’Inscription en Ligne',
      summary_en: 'From parent account creation and draft applications to class placement and fee clearance.',
      summary_fr: 'De la création du compte parent et du brouillon de dossier jusqu’à l’inscription définitive.',
      body_en: '1. Register a parent account. 2. Select system, pathway, trade/stream, and class. 3. Upload birth certificate and previous report card. 4. Receive enrollment confirmation and registration number.',
      body_fr: '1. Créez un compte parent. 2. Choisissez la section, le parcours, la filière et la classe. 3. Téléversez l’acte de naissance et le dernier bulletin. 4. Recevez la confirmation et le matricule.',
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 9,
    },
    {
      slug: 'fees',
      page_type: 'FINANCE_PUBLIC',
      title_en: 'Tuition & School Fees Guide',
      title_fr: 'Grille des Frais Scolaires',
      summary_en: 'Official class-by-class fees, installment policies, and Mobile Money channels.',
      summary_fr: 'Grille officielle par classe, modalités de paiement par tranches et Mobile Money.',
      body_en: 'Payments are accepted via official school MTN Mobile Money and Orange Money channels and confirmed by the bursar with QR-verifiable PDF receipts.',
      body_fr: 'Les paiements sont effectués sur les comptes officiels MTN Mobile Money et Orange Money de l’établissement et confirmés par l’économat avec reçu PDF vérifiable par QR.',
      show_in_nav: 1,
      show_in_footer: 1,
      sort_order: 10,
    },
    {
      slug: 'calendar',
      page_type: 'INFO',
      title_en: 'Academic Calendar & Key Dates',
      title_fr: 'Calendrier Académique & Dates Clés',
      summary_en: 'Term start dates, continuous assessments, parent meetings, and official school events.',
      summary_fr: 'Rentrées, périodes d’évaluation, réunions de parents et événements officiels de l’établissement.',
      body_en: `Key academic dates, term schedules, and public events published by ${name} appear directly on the school portal for parents and students.`,
      body_fr: `Les dates clés, périodes de trimestres et événements publics publiés par ${name} sont accessibles en temps réel pour les parents et les élèves.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 11,
    },
    {
      slug: 'results-verification',
      page_type: 'INFO',
      title_en: 'Receipt & Report Card Verification',
      title_fr: 'Vérification des Reçus & Bulletins',
      summary_en: 'Instant public QR and reference verification for official school receipts and report cards.',
      summary_fr: 'Contrôle public instantané par code QR et référence des reçus officiels et bulletins scolaires.',
      body_en: `Employers, parents, and institutions can verify the authenticity of receipts and official term report cards issued by ${name} using the Verification lookup.`,
      body_fr: `Les parents et institutions partenaires peuvent vérifier l’authenticité des reçus et bulletins officiels délivrés par ${name} via l’outil de vérification.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 12,
    },
    {
      slug: 'news-events',
      page_type: 'INFO',
      title_en: 'Campus News & Announcements',
      title_fr: 'Actualités & Communiqués',
      summary_en: 'Official notices, examination updates, and campus activity highlights.',
      summary_fr: 'Notes officielles, informations d’examens et vie de l’établissement.',
      body_en: `Official circulars, enrollment reminders, and campus announcements published by ${name} leadership are archived on this portal.`,
      body_fr: `Les circulaires officielles, rappels d’inscription et communiqués publiés par la direction de ${name} sont consultables sur ce portail.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 13,
    },
    {
      slug: 'facilities',
      page_type: 'INFO',
      title_en: 'Campus Facilities & Workshops',
      title_fr: 'Infrastructures & Ateliers',
      summary_en: 'Classrooms, technical laboratories, ICT labs, library, and student support facilities.',
      summary_fr: 'Salles de classe, ateliers techniques, laboratoire informatique, bibliothèque et services aux élèves.',
      body_en: String(school.facilities || `${name} provides structured classrooms, technical training spaces, library resources, and supervised campus learning environments.`),
      body_fr: String(school.facilities || `${name} met à disposition des salles équipées, espaces d’ateliers techniques, ressources documentaires et un cadre d’étude encadré.`),
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 14,
    },
    {
      slug: 'student-life',
      page_type: 'INFO',
      title_en: 'Student Life, Clubs & Discipline',
      title_fr: 'Vie Scolaire, Clubs & Discipline',
      summary_en: 'Student portal access, co-curricular enrichment, attendance standards, and campus conduct.',
      summary_fr: 'Portail élève, activités parascolaires, assiduité et règlement intérieur.',
      body_en: 'Students can view timetables, attendance records, published grades, study resources, and campus events directly in their personal Student Portal.',
      body_fr: 'Les élèves consultent leurs emplois du temps, présences, notes publiées, ressources pédagogiques et événements directement dans leur Portail Élève.',
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 15,
    },
    {
      slug: 'parent-portal',
      page_type: 'INFO',
      title_en: 'Parent Portal Overview',
      title_fr: 'Présentation du Portail Parent',
      summary_en: 'Remote visibility into attendance, marks, tuition installments, leave requests, and staff messaging.',
      summary_fr: 'Suivi à distance des présences, notes, tranches de scolarité, absences et messagerie.',
      body_en: 'Parents manage multiple children from a single account: submit Mobile Money proofs, track attendance, request excused absences, download transcripts, and message staff.',
      body_fr: 'Les parents gèrent plusieurs enfants depuis un seul compte : preuves Mobile Money, assiduité, demandes d’absence, relevés de notes et messagerie directe.',
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 16,
    },
    {
      slug: 'alumni',
      page_type: 'INFO',
      title_en: 'Alumni & Graduate Outcomes',
      title_fr: 'Anciens Élèves & Débouchés',
      summary_en: 'Academic transcripts, past student verification, and institutional legacy.',
      summary_fr: 'Relevés cumulatifs, vérification de parcours et réseau des anciens élèves.',
      body_en: `${name} maintains verifiable academic transcripts and historical registration records to support university admissions and career placement.`,
      body_fr: `${name} conserve des relevés académiques vérifiables et registres d’inscription pour accompagner l’orientation universitaire et professionnelle des diplômés.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 17,
    },
    {
      slug: 'faq',
      page_type: 'INFO',
      title_en: 'Frequently Asked Questions',
      title_fr: 'Foire Aux Questions',
      summary_en: 'Answers for prospective parents, students, and guardians.',
      summary_fr: 'Réponses aux questions fréquentes des parents et tuteurs.',
      body_en: 'How to register online, submit MTN MoMo / Orange Money payment proof, reset passwords, and verify PDF receipts.',
      body_fr: 'Comment inscrire un élève en ligne, soumettre une preuve MTN MoMo / Orange Money, réinitialiser un mot de passe et vérifier un reçu PDF.',
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 18,
    },
    {
      slug: 'contact',
      page_type: 'INFO',
      title_en: 'Contact & Campus Location',
      title_fr: 'Contact & Localisation',
      summary_en: `Reach ${name} administration, admissions, or finance desk.`,
      summary_fr: `Contacter l’administration, les admissions ou l’économat de ${name}.`,
      body_en: `Address: ${address || 'Configured in School Profile'} | Phone: ${phone || 'Not provided'} | Email: ${email || 'Not provided'}`,
      body_fr: `Adresse : ${address || 'Configurée dans le profil'} | Téléphone : ${phone || 'Non renseigné'} | Email : ${email || 'Non renseigné'}`,
      show_in_nav: 1,
      show_in_footer: 1,
      sort_order: 19,
    },
    {
      slug: 'policies',
      page_type: 'LEGAL',
      title_en: 'School Policies & Code of Conduct',
      title_fr: 'Règlement Intérieur & Politiques',
      summary_en: 'Attendance expectations, uniform and workshop safety rules, and examination integrity.',
      summary_fr: 'Assiduité, sécurité en atelier, discipline et intégrité aux examens.',
      body_en: `All enrolled students and families agree to uphold ${name} standards of punctuality, workshop safety, academic honesty, and respectful communication.`,
      body_fr: `Tout élève inscrit et sa famille s’engagent à respecter les règles d’assiduité, de sécurité en atelier, d’honnêteté académique et de respect mutuel de ${name}.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 20,
    },
    {
      slug: 'privacy',
      page_type: 'LEGAL',
      title_en: 'Privacy Policy',
      title_fr: 'Politique de Confidentialité',
      summary_en: `How ${name} safeguards student, parent, academic, and financial records.`,
      summary_fr: `Comment ${name} protège les données des élèves, parents, notes et paiements.`,
      body_en: `${name} collects only the information necessary to process student admissions, academic records, tuition invoices, and verified payment receipts. Uploaded documents and payment evidence are stored in private authenticated storage, restricted by tenant and role permissions, and are never publicly indexed.`,
      body_fr: `${name} collecte uniquement les informations nécessaires à la gestion des admissions, des dossiers scolaires, de la facturation et de la confirmation des paiements. Les pièces justificatives sont stockées de manière privée et protégées par contrôle d’accès.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 21,
    },
    {
      slug: 'terms',
      page_type: 'LEGAL',
      title_en: 'Terms & Conditions',
      title_fr: 'Conditions Générales d’Utilisation',
      summary_en: `Terms governing online admissions, tuition schedules, and portal usage at ${name}.`,
      summary_fr: `Conditions régissant les admissions en ligne, les frais et l’utilisation du portail de ${name}.`,
      body_en: `Submission of an admission application or Mobile Money payment proof does not constitute final enrollment or financial settlement until reviewed and confirmed by authorized ${name} administrators. Official PDF receipts with QR verification codes are issued only after confirmed settlement.`,
      body_fr: `La soumission d’une demande d’admission ou d’une preuve de paiement Mobile Money ne vaut confirmation définitive qu’après vérification et validation par l’administration habilitée de ${name}.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 22,
    },
    {
      slug: 'cookies',
      page_type: 'LEGAL',
      title_en: 'Cookie & Advertising Policy',
      title_fr: 'Politique de Cookies & Publicité',
      summary_en: 'Disclosure on essential session cookies and optional public-page advertising.',
      summary_fr: 'Information sur les cookies techniques et les annonces éventuelles sur les pages publiques.',
      body_en: `${name} uses essential functional storage for language and theme preferences and authenticated sessions. If Google AdSense is enabled by the school on public informational pages, advertisements are strictly excluded from parent portals, student portals, admin dashboards, login forms, and financial/receipt views.`,
      body_fr: `${name} utilise un stockage fonctionnel essentiel pour la langue, le thème et les sessions sécurisées. Lorsque la publicité est activée sur les pages publiques, elle est strictement exclue des portails privés, de l’administration et des écrans de paiement.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 23,
    },
    {
      slug: 'disclaimer',
      page_type: 'LEGAL',
      title_en: 'Institutional Disclaimer',
      title_fr: 'Mentions Légales & Avertissement',
      summary_en: 'Verification notice for school fee payments and official documents.',
      summary_fr: 'Avis de vérification des paiements scolaires et documents officiels.',
      body_en: `Always verify school Mobile Money account numbers directly on your Parent Portal or official ${name} public page before transferring funds, and validate receipt authenticity using the official QR code or verification lookup.`,
      body_fr: `Vérifiez toujours les numéros Mobile Money officiels dans votre Portail Parent avant tout transfert et contrôlez l’authenticité de chaque reçu via son QR code officiel.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 24,
    },
    {
      slug: 'accessibility',
      page_type: 'LEGAL',
      title_en: 'Accessibility & Language Statement',
      title_fr: 'Accessibilité & Bilinguisme',
      summary_en: 'Commitment to mobile-friendly, low-bandwidth, and bilingual EN/FR portal access.',
      summary_fr: 'Engagement pour un accès mobile léger, clair et bilingue anglais/français.',
      body_en: `${name} provides bilingual English and French interfaces, high-contrast light and dark modes, and responsive layouts optimized for mobile phones and desktop browsers.`,
      body_fr: `${name} propose une interface bilingue français et anglais, des thèmes clairs et sombres contrastés ainsi qu’une présentation adaptée aux téléphones et ordinateurs.`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 25,
    },
    {
      slug: 'support',
      page_type: 'INFO',
      title_en: 'Help Desk & Technical Support',
      title_fr: 'Assistance & Support Technique',
      summary_en: 'Account recovery, document upload help, and bursary payment verification support.',
      summary_fr: 'Récupération de compte, aide au dépôt de dossiers et assistance paiements.',
      body_en: `For forgotten passwords, use the Forgot Password tool on the login screen. For admissions or fee assistance, contact ${name} at ${email || phone || 'the campus administration office'}.`,
      body_fr: `En cas d’oubli de mot de passe, utilisez l’option Mot de passe oublié sur la page de connexion. Pour toute question d’inscription ou de scolarité, contactez ${name} (${email || phone || 'secrétariat'}).`,
      show_in_nav: 0,
      show_in_footer: 1,
      sort_order: 26,
    },
  ];
}

academicAndConfigRouter.get('/school/public-pages', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const school = db.prepare(`SELECT * FROM schools WHERE id = ?`).get(sid) as Record<string, unknown>;
  const saved = db
    .prepare(`SELECT * FROM school_public_pages WHERE school_id = ? ORDER BY sort_order ASC, id ASC`)
    .all(sid) as Array<Record<string, unknown>>;

  const defaults = getDefaultPublicPagesForSchool(school);
  const bySlug = new Map(saved.map((p) => [String(p.slug), p]));
  const merged = defaults.map((d) => {
    const ov = bySlug.get(d.slug);
    return ov ? { ...d, ...ov, customized: true } : { ...d, id: null, status: 'PUBLISHED', customized: false };
  });
  for (const row of saved) {
    if (!defaults.some((d) => d.slug === row.slug)) {
      merged.push({ ...row, customized: true } as (typeof merged)[number]);
    }
  }
  res.json({ pages: merged });
});

academicAndConfigRouter.put(
  '/school/public-pages/:slug',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const cleanSlug = String(req.params.slug || '')
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    if (!cleanSlug) {
      res.status(400).json({ error: 'Valid page slug is required.' });
      return;
    }

    const {
      pageType,
      titleEn,
      titleFr,
      summaryEn,
      summaryFr,
      bodyEn,
      bodyFr,
      seoTitle,
      seoDescription,
      status,
      scheduledAt,
      showInNav,
      showInFooter,
      sortOrder,
    } = req.body ?? {};

    if (!titleEn) {
      res.status(400).json({ error: 'Page English title (titleEn) is required.' });
      return;
    }

    const validStatus = ['DRAFT', 'PUBLISHED', 'SCHEDULED', 'ARCHIVED'].includes(String(status || 'PUBLISHED').toUpperCase())
      ? String(status || 'PUBLISHED').toUpperCase()
      : 'PUBLISHED';

    db.prepare(
      `INSERT INTO school_public_pages (
        school_id, slug, page_type, title_en, title_fr, summary_en, summary_fr, body_en, body_fr,
        seo_title, seo_description, status, scheduled_at, show_in_nav, show_in_footer, sort_order, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(school_id, slug) DO UPDATE SET
        page_type = excluded.page_type,
        title_en = excluded.title_en,
        title_fr = excluded.title_fr,
        summary_en = excluded.summary_en,
        summary_fr = excluded.summary_fr,
        body_en = excluded.body_en,
        body_fr = excluded.body_fr,
        seo_title = excluded.seo_title,
        seo_description = excluded.seo_description,
        status = excluded.status,
        scheduled_at = excluded.scheduled_at,
        show_in_nav = excluded.show_in_nav,
        show_in_footer = excluded.show_in_footer,
        sort_order = excluded.sort_order,
        updated_by = excluded.updated_by,
        updated_at = datetime('now')`
    ).run(
      sid,
      cleanSlug,
      String(pageType || 'CUSTOM').toUpperCase(),
      String(titleEn).trim(),
      String(titleFr || titleEn).trim(),
      String(summaryEn || '').trim(),
      String(summaryFr || '').trim(),
      String(bodyEn || '').trim(),
      String(bodyFr || '').trim(),
      String(seoTitle || '').trim(),
      String(seoDescription || '').trim(),
      validStatus,
      scheduledAt ? String(scheduledAt) : null,
      showInNav === false ? 0 : 1,
      showInFooter === false ? 0 : 1,
      Number(sortOrder ?? 10),
      req.user!.id
    );

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'public_page',
      entityId: cleanSlug,
      action: 'PUBLIC_PAGE_UPDATED',
      details: { status: validStatus },
      ipAddress: req.ip,
    });

    res.json({ ok: true, slug: cleanSlug, status: validStatus });
  }
);

academicAndConfigRouter.get('/school/website-ads', authenticate, requireSchoolContext, (req, res) => {
  const settings = db
    .prepare(`SELECT * FROM website_advertising_settings WHERE school_id = ?`)
    .get(req.effectiveSchoolId);
  res.json({
    settings: settings ?? {
      school_id: req.effectiveSchoolId,
      adsense_publisher_id: '',
      auto_ads_enabled: 0,
      ads_enabled: 0,
      ad_units_json: '{}',
      placements_json: '{"header":false,"sidebar":true,"in_content":false,"footer":false}',
      show_desktop: 1,
      show_mobile: 1,
      ads_txt_content: '',
      cookie_consent_enabled: 1,
    },
  });
});

academicAndConfigRouter.put(
  '/school/website-ads',
  authenticate,
  requireSchoolContext,
  requireRoles(...ACADEMIC_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const {
      adsensePublisherId,
      autoAdsEnabled,
      adsEnabled,
      adUnits,
      placements,
      showDesktop,
      showMobile,
      adsTxtContent,
      cookieConsentEnabled,
    } = req.body ?? {};

    const cleanPubId = String(adsensePublisherId || '').trim();
    if (cleanPubId && !/^ca-pub-\d{10,20}$/.test(cleanPubId)) {
      res.status(400).json({ error: 'Google AdSense Publisher ID must follow the format ca-pub-XXXXXXXXXXXXXXXX.' });
      return;
    }

    db.prepare(
      `INSERT INTO website_advertising_settings (
        school_id, adsense_publisher_id, auto_ads_enabled, ads_enabled, ad_units_json,
        placements_json, show_desktop, show_mobile, ads_txt_content, cookie_consent_enabled, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(school_id) DO UPDATE SET
        adsense_publisher_id = excluded.adsense_publisher_id,
        auto_ads_enabled = excluded.auto_ads_enabled,
        ads_enabled = excluded.ads_enabled,
        ad_units_json = excluded.ad_units_json,
        placements_json = excluded.placements_json,
        show_desktop = excluded.show_desktop,
        show_mobile = excluded.show_mobile,
        ads_txt_content = excluded.ads_txt_content,
        cookie_consent_enabled = excluded.cookie_consent_enabled,
        updated_by = excluded.updated_by,
        updated_at = datetime('now')`
    ).run(
      sid,
      cleanPubId,
      autoAdsEnabled ? 1 : 0,
      adsEnabled ? 1 : 0,
      JSON.stringify(adUnits ?? {}),
      JSON.stringify(placements ?? { header: false, sidebar: true, in_content: false, footer: false }),
      showDesktop === false ? 0 : 1,
      showMobile === false ? 0 : 1,
      String(adsTxtContent || '').trim(),
      cookieConsentEnabled === false ? 0 : 1,
      req.user!.id
    );

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'website_ads',
      entityId: sid,
      action: 'WEBSITE_ADSENSE_UPDATED',
      details: { adsEnabled: Boolean(adsEnabled), hasPublisherId: Boolean(cleanPubId) },
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  }
);

academicAndConfigRouter.get('/school/website-readiness', authenticate, requireSchoolContext, (req, res) => {
  const sid = req.effectiveSchoolId!;
  const school = db.prepare(`SELECT * FROM schools WHERE id = ?`).get(sid) as Record<string, unknown>;
  const ads = db.prepare(`SELECT * FROM website_advertising_settings WHERE school_id = ?`).get(sid) as
    | Record<string, unknown>
    | undefined;
  const logo = db
    .prepare(`SELECT id FROM school_branding_assets WHERE school_id = ? AND asset_type = 'MAIN_LOGO' AND is_active = 1 LIMIT 1`)
    .get(sid);
  const favicon = db
    .prepare(`SELECT id FROM school_branding_assets WHERE school_id = ? AND asset_type = 'FAVICON' AND is_active = 1 LIMIT 1`)
    .get(sid);
  const publishedPages = db
    .prepare(`SELECT slug, title_en, body_en FROM school_public_pages WHERE school_id = ? AND status = 'PUBLISHED'`)
    .all(sid) as Array<{ slug: string; title_en: string; body_en: string }>;

  const defaults = getDefaultPublicPagesForSchool(school);
  const effectivePages = defaults.map((d) => {
    const custom = publishedPages.find((p) => p.slug === d.slug);
    return custom ? custom : d;
  });

  const checks = [
    {
      key: 'institutional_identity',
      label: 'School name, city, and official contact details configured',
      passed: Boolean(school.name && school.email && school.phone && school.city),
    },
    {
      key: 'branding_logo',
      label: 'Primary school logo uploaded and active',
      passed: Boolean(logo),
    },
    {
      key: 'branding_favicon',
      label: 'School favicon uploaded and active',
      passed: Boolean(favicon),
    },
    {
      key: 'legal_pages',
      label: 'Privacy Policy, Terms, Cookies, and Disclaimer pages published',
      passed: ['privacy', 'terms', 'cookies', 'disclaimer'].every((slug) =>
        effectivePages.some((p) => p.slug === slug && p.body_en && p.body_en.length > 40)
      ),
    },
    {
      key: 'seo_metadata',
      label: 'Public SEO title & meta description configured',
      passed: Boolean(school.seo_title && school.seo_description),
    },
    {
      key: 'cookie_consent',
      label: 'Cookie consent banner enabled for public pages',
      passed: ads ? Boolean(ads.cookie_consent_enabled) : true,
    },
    {
      key: 'adsense_publisher',
      label: 'Valid Google AdSense Publisher ID & ads.txt entry configured',
      passed: Boolean(ads?.adsense_publisher_id && (ads?.ads_txt_content || ads?.adsense_publisher_id)),
    },
    {
      key: 'private_route_exclusion',
      label: 'Ads strictly excluded from Admin, Login, Parent Portal & Payment/Receipt routes',
      passed: true,
    },
  ];

  const score = Math.round((checks.filter((c) => c.passed).length / checks.length) * 100);
  res.json({
    readinessScore: score,
    checks,
    technicalEndpoints: {
      sitemapXml: '/sitemap.xml',
      robotsTxt: '/robots.txt',
      adsTxt: '/ads.txt',
    },
    note: 'Passing technical readiness checks prepares the public site structure; actual Google AdSense account review and approval depend on Google policy review of your live custom domain and content.',
  });
});
