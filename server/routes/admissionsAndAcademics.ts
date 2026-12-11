import crypto from 'crypto';
import { Router } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { db, DOCUMENTS_DIR, logAudit } from '../db.ts';
import {
  authenticate,
  escapeHtml,
  hashPassword,
  requireRoles,
  requireSchoolContext,
  resolveSafePrivatePath,
  validateUploadedFile,
} from '../security.ts';
import { sendEmailNotification } from '../services/notificationService.ts';
import { createStudentFeeSnapshotAndInvoices } from '../services/feeSnapshotService.ts';
import { enrolStudentIntoCurriculumSubjects } from '../services/curriculumService.ts';
import { runReportCardOcr } from '../services/ocrService.ts';
import { assertTenantQuota, SaasLimitError } from '../services/saasService.ts';

export const admissionsAndAcademicsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function getParentForUser(schoolId: number, userId: number) {
  return db
    .prepare(`SELECT * FROM parents WHERE school_id = ? AND user_id = ?`)
    .get(schoolId, userId) as { id: number; full_name: string; email: string; phone: string } | undefined;
}

class HttpRouteError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function enrollStudentRecords(params: {
  schoolId: number;
  parentId: number;
  admissionId: number | null;
  studentFullName: string;
  dateOfBirth: string;
  gender: string;
  nationality: string;
  classRow: {
    id: number;
    academic_year_id: number;
    name: string;
    education_system?: string;
    pathway_type?: string;
    trade_id?: number | null;
    stream_id?: number | null;
  };
  tradeId?: number | null;
  streamId?: number | null;
  studentCategory?: string;
  optionalFeeIds?: number[];
  selectedElectiveIds?: number[];
  actorUserId: number;
  historyNote: string;
}): {
  studentId: number;
  studentRegNo: string;
  invoiceCount: number;
  totalBilled: number;
  snapshotId: number;
  enrolledSubjects: number;
} {
  const {
    schoolId,
    parentId,
    admissionId,
    studentFullName,
    dateOfBirth,
    gender,
    nationality,
    classRow,
    tradeId,
    streamId,
    studentCategory = 'NEW',
    optionalFeeIds = [],
    selectedElectiveIds = [],
    actorUserId,
    historyNote,
  } = params;

  const effectiveTradeId = tradeId !== undefined ? tradeId : classRow.trade_id ?? null;
  const effectiveStreamId = streamId !== undefined ? streamId : classRow.stream_id ?? null;

  const seq =
    (db.prepare(`SELECT COUNT(*) AS cnt FROM students WHERE school_id = ?`).get(schoolId) as { cnt: number }).cnt + 1;
  const studentRegNo = `KRR-${schoolId}-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;

  const stRes = db
    .prepare(
      `INSERT INTO students (
        school_id, parent_id, admission_id, student_reg_no, full_name, date_of_birth,
        gender, nationality, class_id, academic_year_id, status, student_category,
        education_system, pathway_type, trade_id, stream_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?)`
    )
    .run(
      schoolId,
      parentId,
      admissionId,
      studentRegNo,
      studentFullName.trim(),
      dateOfBirth.trim(),
      gender.trim(),
      nationality.trim(),
      classRow.id,
      classRow.academic_year_id,
      String(studentCategory || 'NEW').toUpperCase(),
      classRow.education_system || '',
      classRow.pathway_type || '',
      effectiveTradeId,
      effectiveStreamId
    );
  const sid = Number(stRes.lastInsertRowid);

  db.prepare(
    `INSERT INTO academic_history (school_id, student_id, academic_year_id, from_class_id, to_class_id, action, notes, recorded_by)
     VALUES (?, ?, ?, NULL, ?, 'ENROLLED', ?, ?)`
  ).run(schoolId, sid, classRow.academic_year_id, classRow.id, historyNote, actorUserId);

  const billed = createStudentFeeSnapshotAndInvoices({
    schoolId,
    studentId: sid,
    academicYearId: classRow.academic_year_id,
    classRow,
    tradeId: effectiveTradeId,
    streamId: effectiveStreamId,
    studentCategory: String(studentCategory || 'NEW').toUpperCase(),
    optionalFeeIds,
    actorUserId,
  });

  const subjectEnrolment = enrolStudentIntoCurriculumSubjects({
    schoolId,
    studentId: sid,
    academicYearId: classRow.academic_year_id,
    classId: classRow.id,
    tradeId: effectiveTradeId,
    streamId: effectiveStreamId,
    educationSystem: classRow.education_system,
    pathwayType: classRow.pathway_type,
    selectedElectiveIds,
  });
  if (subjectEnrolment.rejectedReason) {
    throw new HttpRouteError(400, subjectEnrolment.rejectedReason);
  }

  return {
    studentId: sid,
    studentRegNo,
    invoiceCount: billed.invoiceCount,
    totalBilled: billed.totalBilled,
    snapshotId: billed.snapshotId,
    enrolledSubjects: subjectEnrolment.enrolledSubjects,
  };
}

admissionsAndAcademicsRouter.get('/admissions', authenticate, requireSchoolContext, (req, res) => {
  const user = req.user!;
  let rows: unknown[];

  if (user.role === 'parent') {
    const parent = getParentForUser(req.effectiveSchoolId!, user.id);
    if (!parent) {
      res.json({ admissions: [] });
      return;
    }
    rows = db
      .prepare(
        `SELECT a.*, c.name AS requested_class_name, c.section AS requested_class_section,
                COALESCE(a.trade_id, c.trade_id) AS effective_trade_id,
                COALESCE(a.stream_id, c.stream_id) AS effective_stream_id,
                tt.code AS trade_code, tt.name_en AS trade_name,
                es.code AS stream_code, es.name_en AS stream_name
         FROM admissions a
         LEFT JOIN classes c ON c.id = a.requested_class_id
         LEFT JOIN technical_trades tt ON tt.id = COALESCE(a.trade_id, c.trade_id)
         LEFT JOIN education_streams es ON es.id = COALESCE(a.stream_id, c.stream_id)
         WHERE a.school_id = ? AND a.parent_id = ?
         ORDER BY a.updated_at DESC`
      )
      .all(req.effectiveSchoolId, parent.id);
  } else if (
    ['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(user.role)
  ) {
    rows = db
      .prepare(
        `SELECT a.*, c.name AS requested_class_name, c.section AS requested_class_section,
                COALESCE(a.trade_id, c.trade_id) AS effective_trade_id,
                COALESCE(a.stream_id, c.stream_id) AS effective_stream_id,
                tt.code AS trade_code, tt.name_en AS trade_name,
                es.code AS stream_code, es.name_en AS stream_name
         FROM admissions a
         LEFT JOIN classes c ON c.id = a.requested_class_id
         LEFT JOIN technical_trades tt ON tt.id = COALESCE(a.trade_id, c.trade_id)
         LEFT JOIN education_streams es ON es.id = COALESCE(a.stream_id, c.stream_id)
         WHERE a.school_id = ?
         ORDER BY a.updated_at DESC`
      )
      .all(req.effectiveSchoolId);
  } else {
    res.status(403).json({ error: 'Admissions records are restricted.' });
    return;
  }

  const admissionsWithDocs = (rows as Array<Record<string, unknown>>).map((adm) => {
    const docs = db
      .prepare(`SELECT id, doc_type, original_filename, mime_type, size_bytes, created_at FROM documents WHERE admission_id = ? AND school_id = ?`)
      .all(adm.id, req.effectiveSchoolId);
    const ocrs = db
      .prepare(`SELECT * FROM ocr_extractions WHERE admission_id = ? AND school_id = ? ORDER BY created_at DESC`)
      .all(adm.id, req.effectiveSchoolId);
    return { ...adm, documents: docs, ocrExtractions: ocrs };
  });

  res.json({ admissions: admissionsWithDocs });
});

admissionsAndAcademicsRouter.post(
  '/admissions',
  authenticate,
  requireSchoolContext,
  requireRoles('parent', 'admissions_officer', 'school_owner', 'principal', 'platform_super_admin'),
  (req, res) => {
    const {
      studentFullName,
      dateOfBirth,
      gender,
      nationality,
      previousSchool,
      previousAcademicYear,
      previousClass,
      requestedClassId,
      educationSystem,
      pathwayType,
      tradeId,
      streamId,
      studentCategory,
      selectedElectiveIds,
      parentFullName,
      telephone,
      email,
      residentialAddress,
      emergencyContact,
      submitNow,
    } = req.body ?? {};

    if (!studentFullName) {
      res.status(400).json({ error: 'Student full name is required.' });
      return;
    }

    let parentId: number;
    if (req.user!.role === 'parent') {
      const p = getParentForUser(req.effectiveSchoolId!, req.user!.id);
      if (!p) {
        res.status(400).json({ error: 'Parent profile not found for this school.' });
        return;
      }
      parentId = p.id;
    } else {
      parentId = Number(req.body.parentId);
      if (!parentId) {
        res.status(400).json({ error: 'parentId is required when staff initiates an application.' });
        return;
      }
    }

    const appNo = `APP-${req.effectiveSchoolId}-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const status = submitNow ? 'SUBMITTED' : 'DRAFT';
    const history = [
      {
        at: new Date().toISOString(),
        actorId: req.user!.id,
        status,
        note: submitNow ? 'Application submitted online.' : 'Draft saved.',
      },
    ];

    const insert = db
      .prepare(
        `INSERT INTO admissions (
          school_id, parent_id, application_number, status, student_full_name,
          date_of_birth, gender, nationality, previous_school, previous_academic_year,
          previous_class, requested_class_id, education_system, pathway_type,
          trade_id, stream_id, student_category, selected_elective_ids_json,
          parent_full_name, telephone, email, residential_address, emergency_contact, history_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.effectiveSchoolId,
        parentId,
        appNo,
        status,
        String(studentFullName).trim(),
        String(dateOfBirth || '').trim(),
        String(gender || '').trim(),
        String(nationality || '').trim(),
        String(previousSchool || '').trim(),
        String(previousAcademicYear || '').trim(),
        String(previousClass || '').trim(),
        requestedClassId ? Number(requestedClassId) : null,
        String(educationSystem || '').trim(),
        String(pathwayType || '').trim(),
        tradeId ? Number(tradeId) : null,
        streamId ? Number(streamId) : null,
        String(studentCategory || 'NEW').toUpperCase(),
        JSON.stringify(Array.isArray(selectedElectiveIds) ? selectedElectiveIds.map(Number) : []),
        String(parentFullName || req.user!.full_name).trim(),
        String(telephone || req.user!.phone).trim(),
        String(email || req.user!.email).trim(),
        String(residentialAddress || '').trim(),
        String(emergencyContact || '').trim(),
        JSON.stringify(history)
      );

    logAudit({
      schoolId: req.effectiveSchoolId!,
      actorUserId: req.user!.id,
      entityType: 'admission',
      entityId: Number(insert.lastInsertRowid),
      action: submitNow ? 'ADMISSION_SUBMITTED' : 'ADMISSION_DRAFT_SAVED',
      details: { applicationNumber: appNo },
      ipAddress: req.ip,
    });

    res.status(201).json({ id: Number(insert.lastInsertRowid), applicationNumber: appNo, status });
  }
);

admissionsAndAcademicsRouter.patch('/admissions/:id', authenticate, requireSchoolContext, (req, res) => {
  const adm = db
    .prepare(`SELECT * FROM admissions WHERE id = ? AND school_id = ?`)
    .get(Number(req.params.id), req.effectiveSchoolId) as Record<string, unknown> | undefined;
  if (!adm) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }

  if (req.user!.role === 'parent') {
    const p = getParentForUser(req.effectiveSchoolId!, req.user!.id);
    if (!p || p.id !== adm.parent_id) {
      res.status(403).json({ error: 'Access denied to this application.' });
      return;
    }
    if (!['DRAFT', 'CORRECTION_REQUESTED'].includes(String(adm.status))) {
      res.status(400).json({ error: 'Only draft or correction-requested applications can be edited.' });
      return;
    }
  } else if (!['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const nextStatus = req.body.submitNow ? 'SUBMITTED' : String(adm.status);
  const prevHistory = JSON.parse(String(adm.history_json || '[]')) as Array<Record<string, unknown>>;
  prevHistory.push({
    at: new Date().toISOString(),
    actorId: req.user!.id,
    status: nextStatus,
    note: req.body.submitNow ? 'Application submitted/resubmitted.' : 'Draft updated.',
  });

  db.prepare(
    `UPDATE admissions SET
      student_full_name = COALESCE(?, student_full_name),
      date_of_birth = COALESCE(?, date_of_birth),
      gender = COALESCE(?, gender),
      nationality = COALESCE(?, nationality),
      previous_school = COALESCE(?, previous_school),
      previous_academic_year = COALESCE(?, previous_academic_year),
      previous_class = COALESCE(?, previous_class),
      requested_class_id = COALESCE(?, requested_class_id),
      education_system = COALESCE(?, education_system),
      pathway_type = COALESCE(?, pathway_type),
      trade_id = COALESCE(?, trade_id),
      stream_id = COALESCE(?, stream_id),
      student_category = COALESCE(?, student_category),
      selected_elective_ids_json = COALESCE(?, selected_elective_ids_json),
      parent_full_name = COALESCE(?, parent_full_name),
      telephone = COALESCE(?, telephone),
      email = COALESCE(?, email),
      residential_address = COALESCE(?, residential_address),
      emergency_contact = COALESCE(?, emergency_contact),
      status = ?,
      history_json = ?,
      updated_at = datetime('now')
     WHERE id = ? AND school_id = ?`
  ).run(
    req.body.studentFullName ?? null,
    req.body.dateOfBirth ?? null,
    req.body.gender ?? null,
    req.body.nationality ?? null,
    req.body.previousSchool ?? null,
    req.body.previousAcademicYear ?? null,
    req.body.previousClass ?? null,
    req.body.requestedClassId ? Number(req.body.requestedClassId) : null,
    req.body.educationSystem ?? null,
    req.body.pathwayType ?? null,
    req.body.tradeId !== undefined ? (req.body.tradeId ? Number(req.body.tradeId) : null) : null,
    req.body.streamId !== undefined ? (req.body.streamId ? Number(req.body.streamId) : null) : null,
    req.body.studentCategory ? String(req.body.studentCategory).toUpperCase() : null,
    Array.isArray(req.body.selectedElectiveIds) ? JSON.stringify(req.body.selectedElectiveIds.map(Number)) : null,
    req.body.parentFullName ?? null,
    req.body.telephone ?? null,
    req.body.email ?? null,
    req.body.residentialAddress ?? null,
    req.body.emergencyContact ?? null,
    nextStatus,
    JSON.stringify(prevHistory),
    Number(req.params.id),
    req.effectiveSchoolId
  );

  res.json({ ok: true, status: nextStatus });
});

admissionsAndAcademicsRouter.post(
  '/admissions/:id/documents',
  authenticate,
  requireSchoolContext,
  upload.single('file'),
  async (req, res) => {
    const adm = db
      .prepare(`SELECT * FROM admissions WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.id), req.effectiveSchoolId) as Record<string, unknown> | undefined;
    if (!adm) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    if (req.user!.role === 'parent') {
      const p = getParentForUser(req.effectiveSchoolId!, req.user!.id);
      if (!p || p.id !== adm.parent_id) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
    } else if (!['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(req.user!.role)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Document file is required.' });
      return;
    }

    const check = validateUploadedFile(req.file.buffer, req.file.originalname, req.file.mimetype);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    const docType = ['STUDENT_PHOTO', 'REPORT_CARD', 'BIRTH_CERTIFICATE', 'ADMISSION_EXTRA'].includes(req.body.docType)
      ? req.body.docType
      : 'ADMISSION_EXTRA';

    const storedName = `doc_${crypto.randomUUID()}${check.ext}`;
    const destPath = resolveSafePrivatePath(DOCUMENTS_DIR, storedName);
    fs.writeFileSync(destPath, req.file.buffer);
    const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');

    const insert = db
      .prepare(
        `INSERT INTO documents (
          school_id, admission_id, owner_user_id, doc_type, original_filename, stored_filename, mime_type, size_bytes, sha256
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.effectiveSchoolId,
        Number(req.params.id),
        req.user!.id,
        docType,
        path.basename(req.file.originalname).slice(0, 180),
        storedName,
        check.detectedMime,
        req.file.buffer.length,
        sha256
      );

    const documentId = Number(insert.lastInsertRowid);
    let ocrResult = null;
    if (docType === 'REPORT_CARD' && req.body.runOcr !== 'false') {
      const cls = adm.requested_class_id
        ? (db
            .prepare(`SELECT min_promotion_average FROM classes WHERE id = ? AND school_id = ?`)
            .get(adm.requested_class_id, req.effectiveSchoolId) as { min_promotion_average: number } | undefined)
        : undefined;
      ocrResult = await runReportCardOcr({
        documentId,
        schoolId: req.effectiveSchoolId!,
        admissionId: Number(req.params.id),
        minPromotionAverage: cls?.min_promotion_average ?? 10.0,
      });
    }

    res.status(201).json({ documentId, docType, ocrResult });
  }
);

admissionsAndAcademicsRouter.get('/documents/:id/download', authenticate, requireSchoolContext, (req, res) => {
  const doc = db
    .prepare(`SELECT * FROM documents WHERE id = ? AND school_id = ?`)
    .get(Number(req.params.id), req.effectiveSchoolId) as
    | {
        id: number;
        school_id: number;
        admission_id: number | null;
        owner_user_id: number;
        doc_type: string;
        original_filename: string;
        stored_filename: string;
        mime_type: string;
      }
    | undefined;

  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  const isStaff = ['platform_super_admin', 'school_owner', 'principal', 'admissions_officer', 'bursar', 'accountant'].includes(
    req.user!.role
  );
  if (!isStaff && doc.owner_user_id !== req.user!.id) {
    res.status(403).json({ error: 'Access denied to this private document.' });
    return;
  }

  try {
    const filePath = resolveSafePrivatePath(DOCUMENTS_DIR, doc.stored_filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Document file not found on storage.' });
      return;
    }
    res.setHeader('Content-Type', doc.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${doc.original_filename.replace(/"/g, '')}"`);
    res.sendFile(filePath);
  } catch {
    res.status(400).json({ error: 'Invalid document path.' });
  }
});

admissionsAndAcademicsRouter.post(
  '/ocr/extract/:documentId',
  authenticate,
  requireSchoolContext,
  async (req, res) => {
    const doc = db
      .prepare(`SELECT * FROM documents WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.documentId), req.effectiveSchoolId) as
      | { id: number; admission_id: number | null; student_id: number | null; owner_user_id: number }
      | undefined;

    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    const isStaff = ['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(req.user!.role);
    if (!isStaff && doc.owner_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const result = await runReportCardOcr({
      documentId: doc.id,
      schoolId: req.effectiveSchoolId!,
      admissionId: doc.admission_id,
      studentId: doc.student_id,
    });
    res.json(result);
  }
);

admissionsAndAcademicsRouter.get(
  '/ocr/extractions',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  (req, res) => {
    const extractions = db
      .prepare(
        `SELECT oe.*, d.original_filename, d.mime_type, a.application_number, a.student_full_name AS app_student_name
         FROM ocr_extractions oe
         JOIN documents d ON d.id = oe.document_id
         LEFT JOIN admissions a ON a.id = oe.admission_id
         WHERE oe.school_id = ?
         ORDER BY oe.created_at DESC`
      )
      .all(req.effectiveSchoolId);
    res.json({ extractions });
  }
);

admissionsAndAcademicsRouter.patch(
  '/ocr/extractions/:id/verify',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  (req, res) => {
    const { verificationStatus, correctedData, promotionEligible, comparisonNotes } = req.body ?? {};
    if (!['VERIFIED', 'REJECTED', 'CLARIFICATION_REQUESTED'].includes(verificationStatus)) {
      res.status(400).json({ error: 'Invalid verification status.' });
      return;
    }

    const existing = db
      .prepare(`SELECT * FROM ocr_extractions WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.id), req.effectiveSchoolId);
    if (!existing) {
      res.status(404).json({ error: 'OCR extraction record not found.' });
      return;
    }

    db.prepare(
      `UPDATE ocr_extractions SET
        verification_status = ?,
        corrected_json = ?,
        promotion_eligible = COALESCE(?, promotion_eligible),
        comparison_notes = COALESCE(?, comparison_notes),
        verified_by = ?,
        verified_at = datetime('now')
       WHERE id = ? AND school_id = ?`
    ).run(
      verificationStatus,
      JSON.stringify(correctedData ?? {}),
      promotionEligible === true ? 1 : promotionEligible === false ? 0 : null,
      comparisonNotes ?? null,
      req.user!.id,
      Number(req.params.id),
      req.effectiveSchoolId
    );

    logAudit({
      schoolId: req.effectiveSchoolId!,
      actorUserId: req.user!.id,
      entityType: 'ocr_extraction',
      entityId: Number(req.params.id),
      action: `OCR_${verificationStatus}`,
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  }
);

admissionsAndAcademicsRouter.post(
  '/admissions/:id/review',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  async (req, res) => {
    const { action, assignedClassId, reasonOrNote } = req.body ?? {};
    if (!['UNDER_REVIEW', 'REQUEST_CORRECTION', 'APPROVE', 'REJECT'].includes(action)) {
      res.status(400).json({ error: 'Invalid admission review action.' });
      return;
    }

    const adm = db
      .prepare(`SELECT * FROM admissions WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.id), req.effectiveSchoolId) as
      | {
          id: number;
          school_id: number;
          parent_id: number;
          application_number: string;
          status: string;
          student_full_name: string;
          date_of_birth: string;
          gender: string;
          nationality: string;
          requested_class_id: number | null;
          trade_id?: number | null;
          stream_id?: number | null;
          student_category?: string;
          selected_elective_ids_json?: string;
          email: string;
          parent_full_name: string;
          history_json: string;
        }
      | undefined;

    if (!adm) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    if ((action === 'REJECT' || action === 'REQUEST_CORRECTION') && !String(reasonOrNote || '').trim()) {
      res.status(400).json({ error: 'A clear reason or correction note is required.' });
      return;
    }

    const school = db.prepare(`SELECT name, currency FROM schools WHERE id = ?`).get(req.effectiveSchoolId) as {
      name: string;
      currency: string;
    };

    let createdStudentId: number | null = null;
    let studentRegNo: string | null = null;

    if (action === 'APPROVE') {
      if (adm.status === 'ENROLLED' || adm.status === 'APPROVED') {
        res.status(409).json({ error: 'Application has already been approved.' });
        return;
      }

      try {
        assertTenantQuota(req.effectiveSchoolId!, { kind: 'student', additionalCount: 1 });
      } catch (err) {
        if (err instanceof SaasLimitError) {
          res.status(err.status).json({ error: err.message, code: err.code });
          return;
        }
        throw err;
      }

      const targetClassId = assignedClassId ? Number(assignedClassId) : adm.requested_class_id;
      if (!targetClassId) {
        res.status(400).json({ error: 'Please assign an official class when approving an admission.' });
        return;
      }

      const classRow = db
        .prepare(
          `SELECT id, academic_year_id, name, education_system, pathway_type, trade_id, stream_id
           FROM classes WHERE id = ? AND school_id = ?`
        )
        .get(targetClassId, req.effectiveSchoolId) as
        | {
            id: number;
            academic_year_id: number;
            name: string;
            education_system?: string;
            pathway_type?: string;
            trade_id?: number | null;
            stream_id?: number | null;
          }
        | undefined;
      if (!classRow) {
        res.status(404).json({ error: 'Assigned class not found in this school.' });
        return;
      }

      let storedElectives: number[] = [];
      try {
        storedElectives = JSON.parse(adm.selected_elective_ids_json || '[]').map(Number);
      } catch {
        storedElectives = [];
      }
      const electiveIds = Array.isArray(req.body?.selectedElectiveIds)
        ? req.body.selectedElectiveIds.map(Number)
        : storedElectives;
      const effectiveTradeId = req.body?.tradeId !== undefined
        ? (req.body.tradeId ? Number(req.body.tradeId) : null)
        : adm.trade_id ?? classRow.trade_id ?? null;
      const effectiveStreamId = req.body?.streamId !== undefined
        ? (req.body.streamId ? Number(req.body.streamId) : null)
        : adm.stream_id ?? classRow.stream_id ?? null;

      try {
        const result = db.transaction(() => {
          const enrolled = enrollStudentRecords({
            schoolId: req.effectiveSchoolId!,
            parentId: adm.parent_id,
            admissionId: adm.id,
            studentFullName: adm.student_full_name,
            dateOfBirth: adm.date_of_birth,
            gender: adm.gender,
            nationality: adm.nationality,
            classRow,
            tradeId: effectiveTradeId,
            streamId: effectiveStreamId,
            studentCategory: req.body?.studentCategory
              ? String(req.body.studentCategory)
              : adm.student_category || 'NEW',
            optionalFeeIds: Array.isArray(req.body?.optionalFeeIds) ? req.body.optionalFeeIds.map(Number) : [],
            selectedElectiveIds: electiveIds,
            actorUserId: req.user!.id,
            historyNote: `Enrolled via ${adm.application_number}`,
          });
          studentRegNo = enrolled.studentRegNo;

          const history = JSON.parse(adm.history_json || '[]') as Array<Record<string, unknown>>;
          history.push({
            at: new Date().toISOString(),
            actorId: req.user!.id,
            status: 'ENROLLED',
            note: `Approved and enrolled into ${classRow.name} (${studentRegNo}).`,
          });

          db.prepare(
            `UPDATE admissions SET status = 'ENROLLED', reviewed_by = ?, reviewed_at = datetime('now'), history_json = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(req.user!.id, JSON.stringify(history), adm.id);

          logAudit({
            schoolId: req.effectiveSchoolId!,
            actorUserId: req.user!.id,
            entityType: 'admission',
            entityId: adm.id,
            action: 'ADMISSION_APPROVED_AND_ENROLLED',
            details: {
              studentId: enrolled.studentId,
              studentRegNo,
              classId: classRow.id,
              tradeId: effectiveTradeId,
              streamId: effectiveStreamId,
              enrolledSubjects: enrolled.enrolledSubjects,
            },
            ipAddress: req.ip,
          });

          return enrolled.studentId;
        })();

        createdStudentId = result;
      } catch (err) {
        if (err instanceof HttpRouteError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        throw err;
      }

      await sendEmailNotification({
        schoolId: req.effectiveSchoolId!,
        to: adm.email,
        subject: `[${school.name}] Admission Approved – ${adm.student_full_name}`,
        category: 'ADMISSION_APPROVED',
        html: `<p>Dear ${escapeHtml(adm.parent_full_name)},</p>
               <p>The admission application <strong>${escapeHtml(adm.application_number)}</strong> for <strong>${escapeHtml(adm.student_full_name)}</strong> has been approved.</p>
               <p>Assigned Registration Number: <strong>${escapeHtml(studentRegNo)}</strong></p>
               <p>Please sign in to your KRR GLOBAL parent portal to review school fees, choose an installment plan, or submit Mobile Money payment proof.</p>`,
      });
    } else {
      const nextStatus =
        action === 'UNDER_REVIEW'
          ? 'UNDER_REVIEW'
          : action === 'REQUEST_CORRECTION'
            ? 'CORRECTION_REQUESTED'
            : 'REJECTED';
      const history = JSON.parse(adm.history_json || '[]') as Array<Record<string, unknown>>;
      history.push({
        at: new Date().toISOString(),
        actorId: req.user!.id,
        status: nextStatus,
        note: reasonOrNote || '',
      });

      db.prepare(
        `UPDATE admissions SET
          status = ?,
          rejection_reason = CASE WHEN ? = 'REJECTED' THEN ? ELSE rejection_reason END,
          correction_note = CASE WHEN ? = 'CORRECTION_REQUESTED' THEN ? ELSE correction_note END,
          reviewed_by = ?,
          reviewed_at = datetime('now'),
          history_json = ?,
          updated_at = datetime('now')
         WHERE id = ? AND school_id = ?`
      ).run(
        nextStatus,
        nextStatus,
        reasonOrNote || '',
        nextStatus,
        reasonOrNote || '',
        req.user!.id,
        JSON.stringify(history),
        adm.id,
        req.effectiveSchoolId
      );

      logAudit({
        schoolId: req.effectiveSchoolId!,
        actorUserId: req.user!.id,
        entityType: 'admission',
        entityId: adm.id,
        action: `ADMISSION_${nextStatus}`,
        details: { note: reasonOrNote },
        ipAddress: req.ip,
      });

      if (nextStatus === 'REJECTED' || nextStatus === 'CORRECTION_REQUESTED') {
        await sendEmailNotification({
          schoolId: req.effectiveSchoolId!,
          to: adm.email,
          subject: `[${school.name}] Admission Update – ${adm.application_number}`,
          category: `ADMISSION_${nextStatus}`,
          html: `<p>Dear ${escapeHtml(adm.parent_full_name)},</p>
                 <p>Your admission application <strong>${escapeHtml(adm.application_number)}</strong> status has been updated to <strong>${escapeHtml(nextStatus.replace('_', ' '))}</strong>.</p>
                 <p>Administrator Note: ${escapeHtml(reasonOrNote)}</p>`,
        });
      }
    }

    res.json({ ok: true, studentId: createdStudentId, studentRegNo });
  }
);

admissionsAndAcademicsRouter.get('/students', authenticate, requireSchoolContext, (req, res) => {
  const user = req.user!;
  let students: unknown[] = [];

  if (user.role === 'parent') {
    const parent = getParentForUser(req.effectiveSchoolId!, user.id);
    if (!parent) {
      res.json({ students: [] });
      return;
    }
    students = db
      .prepare(
        `SELECT st.*, c.name AS class_name, c.section AS class_section, ay.name AS academic_year_name,
                p.full_name AS parent_name, p.phone AS parent_phone, p.email AS parent_email,
                tt.code AS trade_code, tt.name_en AS trade_name, tt.name_fr AS trade_name_fr,
                es.code AS stream_code, es.name_en AS stream_name, es.name_fr AS stream_name_fr
         FROM students st
         LEFT JOIN classes c ON c.id = st.class_id
         LEFT JOIN academic_years ay ON ay.id = st.academic_year_id
         LEFT JOIN technical_trades tt ON tt.id = COALESCE(st.trade_id, c.trade_id)
         LEFT JOIN education_streams es ON es.id = COALESCE(st.stream_id, c.stream_id)
         JOIN parents p ON p.id = st.parent_id
         WHERE st.school_id = ? AND st.parent_id = ?
         ORDER BY st.created_at DESC`
      )
      .all(req.effectiveSchoolId, parent.id);
  } else if (user.role === 'teacher') {
    students = db
      .prepare(
        `SELECT DISTINCT st.*, c.name AS class_name, c.section AS class_section, ay.name AS academic_year_name,
                p.full_name AS parent_name, p.phone AS parent_phone, p.email AS parent_email,
                tt.code AS trade_code, tt.name_en AS trade_name, tt.name_fr AS trade_name_fr,
                es.code AS stream_code, es.name_en AS stream_name, es.name_fr AS stream_name_fr
         FROM students st
         JOIN teacher_assignments ta ON ta.class_id = st.class_id AND ta.school_id = st.school_id
         LEFT JOIN classes c ON c.id = st.class_id
         LEFT JOIN academic_years ay ON ay.id = st.academic_year_id
         LEFT JOIN technical_trades tt ON tt.id = COALESCE(st.trade_id, c.trade_id)
         LEFT JOIN education_streams es ON es.id = COALESCE(st.stream_id, c.stream_id)
         JOIN parents p ON p.id = st.parent_id
         WHERE st.school_id = ? AND ta.teacher_user_id = ?
         ORDER BY st.full_name ASC`
      )
      .all(req.effectiveSchoolId, user.id);
  } else if (user.role === 'student') {
    students = db
      .prepare(
        `SELECT st.*, c.name AS class_name, c.section AS class_section, ay.name AS academic_year_name,
                p.full_name AS parent_name, p.phone AS parent_phone, p.email AS parent_email,
                tt.code AS trade_code, tt.name_en AS trade_name, tt.name_fr AS trade_name_fr,
                es.code AS stream_code, es.name_en AS stream_name, es.name_fr AS stream_name_fr
         FROM students st
         LEFT JOIN classes c ON c.id = st.class_id
         LEFT JOIN academic_years ay ON ay.id = st.academic_year_id
         LEFT JOIN technical_trades tt ON tt.id = COALESCE(st.trade_id, c.trade_id)
         LEFT JOIN education_streams es ON es.id = COALESCE(st.stream_id, c.stream_id)
         JOIN parents p ON p.id = st.parent_id
         WHERE st.school_id = ? AND st.user_id = ?`
      )
      .all(req.effectiveSchoolId, user.id);
  } else if (['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant', 'admissions_officer'].includes(user.role)) {
    students = db
      .prepare(
        `SELECT st.*, c.name AS class_name, c.section AS class_section, ay.name AS academic_year_name,
                p.full_name AS parent_name, p.phone AS parent_phone, p.email AS parent_email,
                tt.code AS trade_code, tt.name_en AS trade_name, tt.name_fr AS trade_name_fr,
                es.code AS stream_code, es.name_en AS stream_name, es.name_fr AS stream_name_fr
         FROM students st
         LEFT JOIN classes c ON c.id = st.class_id
         LEFT JOIN academic_years ay ON ay.id = st.academic_year_id
         LEFT JOIN technical_trades tt ON tt.id = COALESCE(st.trade_id, c.trade_id)
         LEFT JOIN education_streams es ON es.id = COALESCE(st.stream_id, c.stream_id)
         JOIN parents p ON p.id = st.parent_id
         WHERE st.school_id = ?
         ORDER BY st.created_at DESC`
      )
      .all(req.effectiveSchoolId);
  } else {
    res.status(403).json({ error: 'Access denied to student directory.' });
    return;
  }

  res.json({ students });
});

admissionsAndAcademicsRouter.get(
  '/parents',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer', 'bursar', 'accountant'),
  (req, res) => {
    const parents = db
      .prepare(
        `SELECT p.id, p.user_id, p.full_name, p.phone, p.whatsapp_number, p.email, p.address, p.emergency_contact,
                (SELECT COUNT(*) FROM students st WHERE st.parent_id = p.id AND st.school_id = p.school_id) AS child_count
         FROM parents p
         WHERE p.school_id = ?
         ORDER BY p.full_name ASC`
      )
      .all(req.effectiveSchoolId);
    res.json({ parents });
  }
);

function resolveOrCreateParentForEnrollment(params: {
  schoolId: number;
  existingParentId?: unknown;
  parentFullName?: unknown;
  parentEmail?: unknown;
  parentPhone?: unknown;
  whatsappNumber?: unknown;
  address?: unknown;
  emergencyContact?: unknown;
  parentPassword?: unknown;
  rowLabel?: string;
}): {
  parentId: number;
  parentFullName: string;
  parentEmail: string;
  parentPhone: string;
  parentCreated: boolean;
} {
  const {
    schoolId,
    existingParentId,
    parentFullName,
    parentEmail,
    parentPhone,
    whatsappNumber,
    address,
    emergencyContact,
    parentPassword,
    rowLabel,
  } = params;
  const prefix = rowLabel ? `${rowLabel}: ` : '';

  if (existingParentId !== undefined && existingParentId !== null && String(existingParentId).trim() !== '') {
    const existing = db
      .prepare(`SELECT id, full_name, email, phone FROM parents WHERE id = ? AND school_id = ?`)
      .get(Number(existingParentId), schoolId) as
      | { id: number; full_name: string; email: string; phone: string }
      | undefined;
    if (!existing) {
      throw new HttpRouteError(404, `${prefix}Selected parent profile was not found in this school.`);
    }
    return {
      parentId: existing.id,
      parentFullName: existing.full_name,
      parentEmail: existing.email,
      parentPhone: existing.phone,
      parentCreated: false,
    };
  }

  const cleanName = String(parentFullName || '').trim();
  const cleanEmail = String(parentEmail || '').trim().toLowerCase();
  const cleanPhone = String(parentPhone || '').trim();
  if (!cleanName || !cleanEmail) {
    throw new HttpRouteError(400, `${prefix}Parent full name and email are required (or select an existing parent).`);
  }

  const existingUser = db
    .prepare(`SELECT id, school_id, role, full_name, phone FROM users WHERE email = ?`)
    .get(cleanEmail) as
    | { id: number; school_id: number | null; role: string; full_name: string; phone: string }
    | undefined;

  if (existingUser) {
    if (existingUser.school_id !== schoolId || existingUser.role !== 'parent') {
      throw new HttpRouteError(
        409,
        `${prefix}An account with email ${cleanEmail} already exists under another school or staff role.`
      );
    }
    const existingParent = db
      .prepare(`SELECT id, full_name, email, phone FROM parents WHERE school_id = ? AND user_id = ?`)
      .get(schoolId, existingUser.id) as { id: number; full_name: string; email: string; phone: string } | undefined;

    if (existingParent) {
      return {
        parentId: existingParent.id,
        parentFullName: existingParent.full_name,
        parentEmail: existingParent.email,
        parentPhone: existingParent.phone,
        parentCreated: false,
      };
    }

    const pInsert = db
      .prepare(
        `INSERT INTO parents (school_id, user_id, full_name, phone, whatsapp_number, email, address, emergency_contact)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        schoolId,
        existingUser.id,
        cleanName,
        cleanPhone || existingUser.phone,
        String(whatsappNumber || cleanPhone || existingUser.phone).trim(),
        cleanEmail,
        String(address || '').trim(),
        String(emergencyContact || '').trim()
      );
    return {
      parentId: Number(pInsert.lastInsertRowid),
      parentFullName: cleanName,
      parentEmail: cleanEmail,
      parentPhone: cleanPhone || existingUser.phone,
      parentCreated: false,
    };
  }

  if (!parentPassword || String(parentPassword).length < 8) {
    throw new HttpRouteError(
      400,
      `${prefix}A parent portal password of at least 8 characters is required for new parent ${cleanEmail}.`
    );
  }

  const userRes = db
    .prepare(
      `INSERT INTO users (school_id, full_name, email, phone, password_hash, role, language)
       VALUES (?, ?, ?, ?, ?, 'parent', 'en')`
    )
    .run(schoolId, cleanName, cleanEmail, cleanPhone, hashPassword(String(parentPassword)));
  const newUserId = Number(userRes.lastInsertRowid);

  const parentRes = db
    .prepare(
      `INSERT INTO parents (school_id, user_id, full_name, phone, whatsapp_number, email, address, emergency_contact)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      schoolId,
      newUserId,
      cleanName,
      cleanPhone,
      String(whatsappNumber || cleanPhone).trim(),
      cleanEmail,
      String(address || '').trim(),
      String(emergencyContact || '').trim()
    );

  return {
    parentId: Number(parentRes.lastInsertRowid),
    parentFullName: cleanName,
    parentEmail: cleanEmail,
    parentPhone: cleanPhone,
    parentCreated: true,
  };
}

admissionsAndAcademicsRouter.post(
  '/students/enroll',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  async (req, res) => {
    const {
      studentFullName,
      classId,
      tradeId,
      streamId,
      selectedElectiveIds,
      dateOfBirth,
      gender,
      nationality,
      existingParentId,
      parentFullName,
      parentEmail,
      parentPhone,
      whatsappNumber,
      address,
      emergencyContact,
      parentPassword,
      studentCategory,
      optionalFeeIds,
    } = req.body ?? {};

    if (!studentFullName || !String(studentFullName).trim() || !classId) {
      res.status(400).json({ error: 'Student full name and assigned class are required.' });
      return;
    }

    const classRow = db
      .prepare(
        `SELECT id, academic_year_id, name, education_system, pathway_type, trade_id, stream_id
         FROM classes WHERE id = ? AND school_id = ?`
      )
      .get(Number(classId), req.effectiveSchoolId) as
      | {
          id: number;
          academic_year_id: number;
          name: string;
          education_system?: string;
          pathway_type?: string;
          trade_id?: number | null;
          stream_id?: number | null;
        }
      | undefined;
    if (!classRow) {
      res.status(404).json({ error: 'Assigned class not found in this school.' });
      return;
    }

    const effectiveTradeId = tradeId !== undefined ? (tradeId ? Number(tradeId) : null) : classRow.trade_id ?? null;
    const effectiveStreamId = streamId !== undefined ? (streamId ? Number(streamId) : null) : classRow.stream_id ?? null;

    try {
      assertTenantQuota(req.effectiveSchoolId!, { kind: 'student', additionalCount: 1 });
      const outcome = db.transaction(() => {
        const parentInfo = resolveOrCreateParentForEnrollment({
          schoolId: req.effectiveSchoolId!,
          existingParentId,
          parentFullName,
          parentEmail,
          parentPhone,
          whatsappNumber,
          address,
          emergencyContact,
          parentPassword,
        });

        const appNo = `APP-${req.effectiveSchoolId}-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const history = [
          {
            at: new Date().toISOString(),
            actorId: req.user!.id,
            status: 'ENROLLED',
            note: `Directly enrolled into ${classRow.name} by ${req.user!.full_name}.`,
          },
        ];

        const admRes = db
          .prepare(
            `INSERT INTO admissions (
              school_id, parent_id, application_number, status, student_full_name,
              date_of_birth, gender, nationality, requested_class_id,
              education_system, pathway_type, trade_id, stream_id, student_category, selected_elective_ids_json,
              parent_full_name, telephone, email, residential_address, emergency_contact, reviewed_by, reviewed_at, history_json
            ) VALUES (?, ?, ?, 'ENROLLED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)`
          )
          .run(
            req.effectiveSchoolId,
            parentInfo.parentId,
            appNo,
            String(studentFullName).trim(),
            String(dateOfBirth || '').trim(),
            String(gender || '').trim(),
            String(nationality || '').trim(),
            classRow.id,
            classRow.education_system || '',
            classRow.pathway_type || '',
            effectiveTradeId,
            effectiveStreamId,
            String(studentCategory || 'NEW').toUpperCase(),
            JSON.stringify(Array.isArray(selectedElectiveIds) ? selectedElectiveIds.map(Number) : []),
            parentInfo.parentFullName,
            parentInfo.parentPhone,
            parentInfo.parentEmail,
            String(address || '').trim(),
            String(emergencyContact || '').trim(),
            req.user!.id,
            JSON.stringify(history)
          );
        const admissionId = Number(admRes.lastInsertRowid);

        const enrolled = enrollStudentRecords({
          schoolId: req.effectiveSchoolId!,
          parentId: parentInfo.parentId,
          admissionId,
          studentFullName: String(studentFullName).trim(),
          dateOfBirth: String(dateOfBirth || '').trim(),
          gender: String(gender || '').trim(),
          nationality: String(nationality || '').trim(),
          classRow,
          tradeId: effectiveTradeId,
          streamId: effectiveStreamId,
          studentCategory: studentCategory ? String(studentCategory) : 'NEW',
          optionalFeeIds: Array.isArray(optionalFeeIds) ? optionalFeeIds.map(Number) : [],
          selectedElectiveIds: Array.isArray(selectedElectiveIds) ? selectedElectiveIds.map(Number) : [],
          actorUserId: req.user!.id,
          historyNote: `Direct administrator enrollment (${appNo})`,
        });

        logAudit({
          schoolId: req.effectiveSchoolId!,
          actorUserId: req.user!.id,
          entityType: 'student',
          entityId: enrolled.studentId,
          action: 'DIRECT_STUDENT_ENROLLED',
          details: {
            studentRegNo: enrolled.studentRegNo,
            classId: classRow.id,
            tradeId: effectiveTradeId,
            streamId: effectiveStreamId,
            enrolledSubjects: enrolled.enrolledSubjects,
            parentId: parentInfo.parentId,
            parentCreated: parentInfo.parentCreated,
          },
          ipAddress: req.ip,
        });

        return { ...enrolled, parentInfo };
      })();

      const school = db.prepare(`SELECT name FROM schools WHERE id = ?`).get(req.effectiveSchoolId) as { name: string };
      await sendEmailNotification({
        schoolId: req.effectiveSchoolId!,
        to: outcome.parentInfo.parentEmail,
        subject: `[${school.name}] Student Enrolled – ${String(studentFullName).trim()}`,
        category: 'DIRECT_STUDENT_ENROLLED',
        html: `<p>Dear ${escapeHtml(outcome.parentInfo.parentFullName)},</p>
               <p><strong>${escapeHtml(String(studentFullName).trim())}</strong> has been enrolled in <strong>${escapeHtml(classRow.name)}</strong> at ${escapeHtml(school.name)}.</p>
               <p>Student Registration Number: <strong>${escapeHtml(outcome.studentRegNo)}</strong></p>
               <p>Sign in to the KRR GLOBAL Parent Portal to view assigned fee invoices, installment options, and official receipts.</p>`,
      });

      res.status(201).json({
        ok: true,
        studentId: outcome.studentId,
        studentRegNo: outcome.studentRegNo,
        invoiceCount: outcome.invoiceCount,
        totalBilled: outcome.totalBilled,
        parentCreated: outcome.parentInfo.parentCreated,
      });
    } catch (err) {
      if (err instanceof HttpRouteError || err instanceof SaasLimitError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  }
);

admissionsAndAcademicsRouter.post(
  '/students/enroll-batch',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'admissions_officer'),
  (req, res) => {
    const entries = req.body?.entries;
    if (!Array.isArray(entries) || entries.length === 0 || entries.length > 100) {
      res.status(400).json({ error: 'Provide between 1 and 100 student enrollment rows.' });
      return;
    }

    try {
      assertTenantQuota(req.effectiveSchoolId!, { kind: 'student', additionalCount: entries.length });
      const enrolledStudents = db.transaction(() => {
        const results: Array<{
          studentId: number;
          studentRegNo: string;
          fullName: string;
          className: string;
          invoiceCount: number;
          totalBilled: number;
        }> = [];

        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i] as Record<string, unknown>;
          const rowLabel = `Row ${i + 1}`;
          const cleanStudentName = String(entry.studentFullName || '').trim();
          const cid = Number(entry.classId);

          if (!cleanStudentName || !cid) {
            throw new HttpRouteError(400, `${rowLabel}: Student full name and class are required.`);
          }

          const classRow = db
            .prepare(
              `SELECT id, academic_year_id, name, education_system, pathway_type, trade_id, stream_id
               FROM classes WHERE id = ? AND school_id = ?`
            )
            .get(cid, req.effectiveSchoolId) as
            | {
                id: number;
                academic_year_id: number;
                name: string;
                education_system?: string;
                pathway_type?: string;
                trade_id?: number | null;
                stream_id?: number | null;
              }
            | undefined;
          if (!classRow) {
            throw new HttpRouteError(404, `${rowLabel}: Selected class was not found in this school.`);
          }

          const effectiveTradeId =
            entry.tradeId !== undefined ? (entry.tradeId ? Number(entry.tradeId) : null) : classRow.trade_id ?? null;
          const effectiveStreamId =
            entry.streamId !== undefined ? (entry.streamId ? Number(entry.streamId) : null) : classRow.stream_id ?? null;

          const parentInfo = resolveOrCreateParentForEnrollment({
            schoolId: req.effectiveSchoolId!,
            existingParentId: entry.existingParentId,
            parentFullName: entry.parentFullName,
            parentEmail: entry.parentEmail,
            parentPhone: entry.parentPhone,
            whatsappNumber: entry.whatsappNumber,
            parentPassword: entry.parentPassword,
            rowLabel,
          });

          const appNo = `APP-${req.effectiveSchoolId}-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          const history = [
            {
              at: new Date().toISOString(),
              actorId: req.user!.id,
              status: 'ENROLLED',
              note: `Batch enrolled into ${classRow.name} by ${req.user!.full_name}.`,
            },
          ];

          const admRes = db
            .prepare(
              `INSERT INTO admissions (
                school_id, parent_id, application_number, status, student_full_name,
                date_of_birth, gender, nationality, requested_class_id,
                education_system, pathway_type, trade_id, stream_id, student_category,
                parent_full_name, telephone, email, reviewed_by, reviewed_at, history_json
              ) VALUES (?, ?, ?, 'ENROLLED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)`
            )
            .run(
              req.effectiveSchoolId,
              parentInfo.parentId,
              appNo,
              cleanStudentName,
              String(entry.dateOfBirth || '').trim(),
              String(entry.gender || '').trim(),
              String(entry.nationality || '').trim(),
              classRow.id,
              classRow.education_system || '',
              classRow.pathway_type || '',
              effectiveTradeId,
              effectiveStreamId,
              String(entry.studentCategory || 'NEW').toUpperCase(),
              parentInfo.parentFullName,
              parentInfo.parentPhone,
              parentInfo.parentEmail,
              req.user!.id,
              JSON.stringify(history)
            );

          const enrolled = enrollStudentRecords({
            schoolId: req.effectiveSchoolId!,
            parentId: parentInfo.parentId,
            admissionId: Number(admRes.lastInsertRowid),
            studentFullName: cleanStudentName,
            dateOfBirth: String(entry.dateOfBirth || '').trim(),
            gender: String(entry.gender || '').trim(),
            nationality: String(entry.nationality || '').trim(),
            classRow,
            tradeId: effectiveTradeId,
            streamId: effectiveStreamId,
            studentCategory: entry.studentCategory ? String(entry.studentCategory) : 'NEW',
            optionalFeeIds: Array.isArray(entry.optionalFeeIds) ? entry.optionalFeeIds.map(Number) : [],
            selectedElectiveIds: Array.isArray(entry.selectedElectiveIds) ? entry.selectedElectiveIds.map(Number) : [],
            actorUserId: req.user!.id,
            historyNote: `Batch administrator enrollment (${appNo})`,
          });

          logAudit({
            schoolId: req.effectiveSchoolId!,
            actorUserId: req.user!.id,
            entityType: 'student',
            entityId: enrolled.studentId,
            action: 'BATCH_STUDENT_ENROLLED',
            details: { studentRegNo: enrolled.studentRegNo, classId: classRow.id, parentId: parentInfo.parentId },
            ipAddress: req.ip,
          });

          results.push({
            studentId: enrolled.studentId,
            studentRegNo: enrolled.studentRegNo,
            fullName: cleanStudentName,
            className: classRow.name,
            invoiceCount: enrolled.invoiceCount,
            totalBilled: enrolled.totalBilled,
          });
        }

        return results;
      })();

      res.status(201).json({
        ok: true,
        enrolledCount: enrolledStudents.length,
        students: enrolledStudents,
      });
    } catch (err) {
      if (err instanceof HttpRouteError || err instanceof SaasLimitError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      throw err;
    }
  }
);

admissionsAndAcademicsRouter.get('/students/:id/academics', authenticate, requireSchoolContext, (req, res) => {
  const student = db
    .prepare(
      `SELECT st.*, c.name AS class_name, c.section AS class_section, ay.name AS academic_year_name,
              tt.code AS trade_code, tt.name_en AS trade_name, tt.name_fr AS trade_name_fr,
              es.code AS stream_code, es.name_en AS stream_name, es.name_fr AS stream_name_fr
       FROM students st
       LEFT JOIN classes c ON c.id = st.class_id
       LEFT JOIN academic_years ay ON ay.id = st.academic_year_id
       LEFT JOIN technical_trades tt ON tt.id = COALESCE(st.trade_id, c.trade_id)
       LEFT JOIN education_streams es ON es.id = COALESCE(st.stream_id, c.stream_id)
       WHERE st.id = ? AND st.school_id = ?`
    )
    .get(Number(req.params.id), req.effectiveSchoolId) as Record<string, unknown> | undefined;

  if (!student) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }

  if (req.user!.role === 'parent') {
    const p = getParentForUser(req.effectiveSchoolId!, req.user!.id);
    if (!p || p.id !== student.parent_id) {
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
          .get(req.effectiveSchoolId!, req.user!.id, student.class_id)
      : null;
    if (!assigned) {
      res.status(403).json({ error: 'Access denied to student outside assigned classes.' });
      return;
    }
  } else if (!['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  // Parents only see published results; authorized staff/teachers see all results
  const onlyPublished = req.user!.role === 'parent' || req.user!.role === 'student';
  const results = db
    .prepare(
      `SELECT ar.*,
              COALESCE(NULLIF(ar.subject_name_snapshot, ''), s.name) AS subject_name,
              s.code AS subject_code,
              COALESCE(NULLIF(ar.coefficient_snapshot, 0), s.coefficient) AS coefficient
       FROM academic_results ar
       JOIN subjects s ON s.id = ar.subject_id
       WHERE ar.student_id = ? AND ar.school_id = ? ${onlyPublished ? 'AND ar.is_published = 1' : ''}
       ORDER BY ar.term ASC, subject_name ASC`
    )
    .all(student.id, req.effectiveSchoolId);

  const enrolments = db
    .prepare(
      `SELECT sse.*, s.name AS live_subject_name, s.code AS live_subject_code
       FROM student_subject_enrolments sse
       JOIN subjects s ON s.id = sse.subject_id
       WHERE sse.student_id = ? AND sse.school_id = ? AND sse.status = 'ACTIVE'
       ORDER BY sse.enrolment_type ASC, sse.subject_name_snapshot ASC`
    )
    .all(student.id, req.effectiveSchoolId);

  const practicalAssessments = db
    .prepare(
      `SELECT pa.*, s.name AS subject_name, s.code AS subject_code
       FROM practical_assessments pa
       JOIN subjects s ON s.id = pa.subject_id
       WHERE pa.student_id = ? AND pa.school_id = ?
       ORDER BY pa.created_at DESC`
    )
    .all(student.id, req.effectiveSchoolId);

  const attendance = db
    .prepare(`SELECT * FROM attendance WHERE student_id = ? AND school_id = ? ORDER BY attendance_date DESC LIMIT 60`)
    .all(student.id, req.effectiveSchoolId);

  const history = db
    .prepare(
      `SELECT ah.*, fc.name AS from_class_name, tc.name AS to_class_name, ay.name AS academic_year_name
       FROM academic_history ah
       LEFT JOIN classes fc ON fc.id = ah.from_class_id
       LEFT JOIN classes tc ON tc.id = ah.to_class_id
       JOIN academic_years ay ON ay.id = ah.academic_year_id
       WHERE ah.student_id = ? AND ah.school_id = ?
       ORDER BY ah.created_at DESC`
    )
    .all(student.id, req.effectiveSchoolId);

  res.json({ student, results, enrolments, practicalAssessments, attendance, history });
});

admissionsAndAcademicsRouter.post(
  '/academic-results',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'teacher'),
  (req, res) => {
    const { studentId, subjectId, term, caScore, practicalScore, examScore, remarks, isPublished } = req.body ?? {};
    const sidNum = Number(subjectId);
    const termStr = String(term || 'Term 1').trim();

    const student = db
      .prepare(`SELECT * FROM students WHERE id = ? AND school_id = ?`)
      .get(Number(studentId), req.effectiveSchoolId) as
      | { id: number; class_id: number | null; academic_year_id: number | null }
      | undefined;
    if (!student || !student.class_id || !student.academic_year_id) {
      res.status(404).json({ error: 'Student with assigned class and academic year not found.' });
      return;
    }

    if (req.user!.role === 'teacher') {
      const assigned = db
        .prepare(
          `SELECT id FROM teacher_assignments
           WHERE school_id = ? AND teacher_user_id = ? AND class_id = ? AND subject_id = ? AND COALESCE(is_active, 1) = 1`
        )
        .get(req.effectiveSchoolId, req.user!.id, student.class_id, sidNum);
      if (!assigned) {
        res.status(403).json({ error: 'Teachers can only record grades for assigned classes and subjects.' });
        return;
      }
    }

    const activeEnrolments = db
      .prepare(
        `SELECT * FROM student_subject_enrolments
         WHERE school_id = ? AND student_id = ? AND academic_year_id = ? AND status = 'ACTIVE'`
      )
      .all(req.effectiveSchoolId, student.id, student.academic_year_id) as Array<{
      id: number;
      subject_id: number;
      curriculum_version_id: number | null;
      subject_name_snapshot: string;
      coefficient_snapshot: number;
      ca_weight_pct: number;
      practical_weight_pct: number;
      exam_weight_pct: number;
    }>;

    const existingResult = db
      .prepare(
        `SELECT * FROM academic_results
         WHERE school_id = ? AND student_id = ? AND academic_year_id = ? AND subject_id = ? AND term = ?`
      )
      .get(req.effectiveSchoolId, student.id, student.academic_year_id, sidNum, termStr) as
      | {
          id: number;
          coefficient_snapshot: number;
          subject_name_snapshot: string;
          curriculum_version_id: number | null;
          ca_weight_pct: number;
          practical_weight_pct: number;
          exam_weight_pct: number;
        }
      | undefined;

    const matchedEnrolment = activeEnrolments.find((e) => e.subject_id === sidNum);
    if (activeEnrolments.length > 0 && !matchedEnrolment && !existingResult) {
      res.status(400).json({ error: 'Student is not enrolled in this subject under their trade or stream curriculum.' });
      return;
    }

    const subjectRow = db
      .prepare(`SELECT id, name, coefficient FROM subjects WHERE id = ? AND school_id = ?`)
      .get(sidNum, req.effectiveSchoolId) as { id: number; name: string; coefficient: number } | undefined;
    if (!subjectRow) {
      res.status(404).json({ error: 'Subject not found in this school.' });
      return;
    }

    // Preserve historical result snapshot weights when updating an already recorded result;
    // otherwise snapshot from student's registered subject enrolment or legacy 50/0/50 weights.
    const caWeight = existingResult?.ca_weight_pct && existingResult.ca_weight_pct + (existingResult.practical_weight_pct || 0) + (existingResult.exam_weight_pct || 0) === 100
      ? existingResult.ca_weight_pct
      : matchedEnrolment?.ca_weight_pct ?? 50;
    const pracWeight = existingResult?.ca_weight_pct && existingResult.ca_weight_pct + (existingResult.practical_weight_pct || 0) + (existingResult.exam_weight_pct || 0) === 100
      ? existingResult.practical_weight_pct
      : matchedEnrolment?.practical_weight_pct ?? 0;
    const examWeight = existingResult?.ca_weight_pct && existingResult.ca_weight_pct + (existingResult.practical_weight_pct || 0) + (existingResult.exam_weight_pct || 0) === 100
      ? existingResult.exam_weight_pct
      : matchedEnrolment?.exam_weight_pct ?? 50;

    const coefSnapshot = existingResult?.coefficient_snapshot && existingResult.coefficient_snapshot > 0
      ? existingResult.coefficient_snapshot
      : matchedEnrolment?.coefficient_snapshot ?? Number(subjectRow.coefficient || 1);
    const subjectNameSnapshot = existingResult?.subject_name_snapshot || matchedEnrolment?.subject_name_snapshot || subjectRow.name;
    const versionIdSnapshot = existingResult?.curriculum_version_id ?? matchedEnrolment?.curriculum_version_id ?? null;

    const ca = Number(caScore ?? 0);
    const practical = Number(practicalScore ?? 0);
    const exam = Number(examScore ?? 0);
    const total = Number(((ca * caWeight + practical * pracWeight + exam * examWeight) / 100).toFixed(2));
    const weighted = Number((total * coefSnapshot).toFixed(2));
    const grade = total >= 16 ? 'A' : total >= 14 ? 'B' : total >= 12 ? 'C' : total >= 10 ? 'D' : 'F';

    db.prepare(
      `INSERT INTO academic_results (
        school_id, student_id, academic_year_id, class_id, subject_id, term,
        ca_score, practical_score, exam_score, total_score, coefficient_snapshot, weighted_score,
        curriculum_version_id, subject_name_snapshot, ca_weight_pct, practical_weight_pct, exam_weight_pct,
        grade_letter, remarks, is_published, recorded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(school_id, student_id, academic_year_id, subject_id, term) DO UPDATE SET
        ca_score = excluded.ca_score,
        practical_score = excluded.practical_score,
        exam_score = excluded.exam_score,
        total_score = excluded.total_score,
        coefficient_snapshot = excluded.coefficient_snapshot,
        weighted_score = excluded.weighted_score,
        curriculum_version_id = COALESCE(academic_results.curriculum_version_id, excluded.curriculum_version_id),
        subject_name_snapshot = COALESCE(NULLIF(academic_results.subject_name_snapshot, ''), excluded.subject_name_snapshot),
        ca_weight_pct = excluded.ca_weight_pct,
        practical_weight_pct = excluded.practical_weight_pct,
        exam_weight_pct = excluded.exam_weight_pct,
        grade_letter = excluded.grade_letter,
        remarks = excluded.remarks,
        is_published = excluded.is_published,
        recorded_by = excluded.recorded_by`
    ).run(
      req.effectiveSchoolId,
      student.id,
      student.academic_year_id,
      student.class_id,
      sidNum,
      termStr,
      ca,
      practical,
      exam,
      total,
      coefSnapshot,
      weighted,
      versionIdSnapshot,
      subjectNameSnapshot,
      caWeight,
      pracWeight,
      examWeight,
      grade,
      String(remarks || '').trim(),
      isPublished ? 1 : 0,
      req.user!.id
    );

    res.status(201).json({
      ok: true,
      totalScore: total,
      weightedScore: weighted,
      coefficient: coefSnapshot,
      gradeLetter: grade,
    });
  }
);

admissionsAndAcademicsRouter.patch(
  '/academic-results/publish',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal'),
  (req, res) => {
    const { classId, term, publish } = req.body ?? {};
    db.prepare(
      `UPDATE academic_results SET is_published = ?
       WHERE school_id = ? AND class_id = ? AND term = ?`
    ).run(publish === false ? 0 : 1, req.effectiveSchoolId, Number(classId), String(term));
    res.json({ ok: true });
  }
);

admissionsAndAcademicsRouter.post(
  '/attendance',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'teacher'),
  (req, res) => {
    const { studentId, attendanceDate, status, note } = req.body ?? {};
    if (!['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].includes(status)) {
      res.status(400).json({ error: 'Invalid attendance status.' });
      return;
    }
    const student = db
      .prepare(`SELECT id, class_id, academic_year_id FROM students WHERE id = ? AND school_id = ?`)
      .get(Number(studentId), req.effectiveSchoolId) as
      | { id: number; class_id: number; academic_year_id: number }
      | undefined;
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    db.prepare(
      `INSERT INTO attendance (school_id, student_id, class_id, academic_year_id, attendance_date, status, note, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(school_id, student_id, attendance_date) DO UPDATE SET
         status = excluded.status,
         note = excluded.note,
         recorded_by = excluded.recorded_by`
    ).run(
      req.effectiveSchoolId,
      student.id,
      student.class_id,
      student.academic_year_id,
      attendanceDate || new Date().toISOString().slice(0, 10),
      status,
      String(note || '').trim(),
      req.user!.id
    );
    res.status(201).json({ ok: true });
  }
);

admissionsAndAcademicsRouter.post(
  '/students/:id/transition',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal'),
  (req, res) => {
    const { action, toClassId, academicYearId, tradeId, streamId, selectedElectiveIds, averageScore, notes } = req.body ?? {};
    if (!['PROMOTED', 'REPEATED', 'TRANSFERRED', 'GRADUATED'].includes(action)) {
      res.status(400).json({ error: 'Invalid transition action.' });
      return;
    }

    const student = db
      .prepare(`SELECT * FROM students WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.id), req.effectiveSchoolId) as
      | {
          id: number;
          class_id: number | null;
          academic_year_id: number | null;
          trade_id?: number | null;
          stream_id?: number | null;
          education_system?: string;
          pathway_type?: string;
        }
      | undefined;
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const targetClassId = toClassId ? Number(toClassId) : student.class_id;
    const targetYearId = Number(academicYearId || student.academic_year_id);
    const targetClassRow = targetClassId
      ? (db
          .prepare(`SELECT id, education_system, pathway_type, trade_id, stream_id FROM classes WHERE id = ? AND school_id = ?`)
          .get(targetClassId, req.effectiveSchoolId) as
          | {
              id: number;
              education_system?: string;
              pathway_type?: string;
              trade_id?: number | null;
              stream_id?: number | null;
            }
          | undefined)
      : undefined;

    const effectiveTradeId = tradeId !== undefined ? (tradeId ? Number(tradeId) : null) : targetClassRow?.trade_id ?? student.trade_id ?? null;
    const effectiveStreamId = streamId !== undefined ? (streamId ? Number(streamId) : null) : targetClassRow?.stream_id ?? student.stream_id ?? null;

    db.transaction(() => {
      const nextStatus = action === 'TRANSFERRED' ? 'TRANSFERRED' : action === 'GRADUATED' ? 'GRADUATED' : 'ACTIVE';
      db.prepare(
        `UPDATE students SET
          class_id = COALESCE(?, class_id),
          academic_year_id = COALESCE(?, academic_year_id),
          trade_id = ?,
          stream_id = ?,
          education_system = COALESCE(NULLIF(?, ''), education_system),
          pathway_type = COALESCE(NULLIF(?, ''), pathway_type),
          status = ?
         WHERE id = ? AND school_id = ?`
      ).run(
        toClassId ? Number(toClassId) : null,
        academicYearId ? Number(academicYearId) : null,
        effectiveTradeId,
        effectiveStreamId,
        targetClassRow?.education_system || '',
        targetClassRow?.pathway_type || '',
        nextStatus,
        student.id,
        req.effectiveSchoolId
      );

      db.prepare(
        `INSERT INTO academic_history (
          school_id, student_id, academic_year_id, from_class_id, to_class_id, action, average_score, notes, recorded_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        req.effectiveSchoolId,
        student.id,
        targetYearId,
        student.class_id,
        targetClassId,
        action,
        averageScore !== undefined ? Number(averageScore) : null,
        String(notes || '').trim(),
        req.user!.id
      );

      if (nextStatus === 'ACTIVE' && targetClassId && targetYearId) {
        enrolStudentIntoCurriculumSubjects({
          schoolId: req.effectiveSchoolId!,
          studentId: student.id,
          academicYearId: targetYearId,
          classId: targetClassId,
          tradeId: effectiveTradeId,
          streamId: effectiveStreamId,
          educationSystem: targetClassRow?.education_system || student.education_system,
          pathwayType: targetClassRow?.pathway_type || student.pathway_type,
          selectedElectiveIds: Array.isArray(selectedElectiveIds) ? selectedElectiveIds.map(Number) : [],
        });
      }
    })();

    res.json({ ok: true });
  }
);
