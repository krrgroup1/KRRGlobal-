import { Router } from 'express';
import fs from 'fs';
import multer from 'multer';
import { db, DOCUMENTS_DIR, logAudit, SCANNER_DIR } from '../db.ts';
import {
  authenticate,
  requireRoles,
  requireSchoolContext,
  resolveSafePrivatePath,
} from '../security.ts';
import {
  analyzeAndVerifyReportCard,
  ExtractedSubjectScore,
  getOrInitScannerConfig,
} from '../services/reportCardScannerService.ts';

export const reportCardScannerRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const SCANNER_VIEW_ROLES = [
  'platform_super_admin',
  'school_owner',
  'principal',
  'admissions_officer',
  'teacher',
] as const;

const SCANNER_ADMIN_ROLES = [
  'platform_super_admin',
  'school_owner',
  'principal',
  'admissions_officer',
] as const;

const SCANNER_CONFIG_ROLES = ['platform_super_admin', 'school_owner', 'principal'] as const;

reportCardScannerRouter.get(
  '/school/report-card-scanner/overview',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCANNER_VIEW_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const config = getOrInitScannerConfig(sid);

    const issuedRecords = db
      .prepare(
        `SELECT rcr.*, st.full_name AS student_name, st.student_reg_no,
                c.name AS class_name, ay.name AS academic_year_name,
                u.full_name AS issued_by_name
         FROM report_card_records rcr
         JOIN students st ON st.id = rcr.student_id
         LEFT JOIN classes c ON c.id = rcr.class_id
         LEFT JOIN academic_years ay ON ay.id = rcr.academic_year_id
         LEFT JOIN users u ON u.id = rcr.issued_by
         WHERE rcr.school_id = ?
         ORDER BY rcr.issued_at DESC
         LIMIT 100`
      )
      .all(sid);

    const scans = db
      .prepare(
        `SELECT rcs.*, u.full_name AS scanned_by_name, rv.full_name AS reviewed_by_name,
                rcr.verification_code AS matched_verification_code,
                adm.application_number AS admission_number,
                st.full_name AS linked_student_name
         FROM report_card_scans rcs
         LEFT JOIN users u ON u.id = rcs.scanned_by_user_id
         LEFT JOIN users rv ON rv.id = rcs.reviewed_by
         LEFT JOIN report_card_records rcr ON rcr.id = rcs.matched_record_id
         LEFT JOIN admissions adm ON adm.id = rcs.admission_id
         LEFT JOIN students st ON st.id = rcs.student_id
         WHERE rcs.school_id = ?
         ORDER BY rcs.created_at DESC, rcs.id DESC
         LIMIT 100`
      )
      .all(sid);

    res.json({ config, issuedRecords, scans });
  }
);

reportCardScannerRouter.put(
  '/school/report-card-scanner/config',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCANNER_CONFIG_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    getOrInitScannerConfig(sid);
    const body = req.body ?? {};

    const toFlag = (v: unknown, fallback: number): number =>
      v === undefined ? fallback : v ? 1 : 0;

    const current = getOrInitScannerConfig(sid);
    const maxSubjectScore = Number(body.max_subject_score ?? current.max_subject_score);
    const minPassingAverage = Number(body.min_passing_average ?? current.min_passing_average);
    const averageTolerance = Number(body.average_tolerance ?? current.average_tolerance);
    const autoAuthenticThreshold = Math.round(Number(body.auto_authentic_threshold ?? current.auto_authentic_threshold));
    const fraudFlagThreshold = Math.round(Number(body.fraud_flag_threshold ?? current.fraud_flag_threshold));

    if (
      Number.isNaN(maxSubjectScore) ||
      maxSubjectScore <= 0 ||
      Number.isNaN(averageTolerance) ||
      averageTolerance < 0 ||
      autoAuthenticThreshold < fraudFlagThreshold ||
      autoAuthenticThreshold > 100 ||
      fraudFlagThreshold < 0
    ) {
      res.status(400).json({
        error:
          'Invalid threshold values. Ensure max score > 0, tolerance >= 0, and 0 <= fraud threshold <= authentic threshold <= 100.',
      });
      return;
    }

    db.prepare(
      `UPDATE report_card_scanner_configs SET
         scanner_enabled = ?,
         allow_public_qr_verification = ?,
         require_verification_code_for_internal = ?,
         check_arithmetic_consistency = ?,
         detect_visual_tampering = ?,
         require_stamp_and_signature = ?,
         detect_duplicate_file_hash = ?,
         strict_student_name_match = ?,
         max_subject_score = ?,
         min_passing_average = ?,
         average_tolerance = ?,
         auto_authentic_threshold = ?,
         fraud_flag_threshold = ?,
         issuer_declaration = ?,
         updated_by = ?,
         updated_at = datetime('now')
       WHERE school_id = ?`
    ).run(
      toFlag(body.scanner_enabled, current.scanner_enabled),
      toFlag(body.allow_public_qr_verification, current.allow_public_qr_verification),
      toFlag(body.require_verification_code_for_internal, current.require_verification_code_for_internal),
      toFlag(body.check_arithmetic_consistency, current.check_arithmetic_consistency),
      toFlag(body.detect_visual_tampering, current.detect_visual_tampering),
      toFlag(body.require_stamp_and_signature, current.require_stamp_and_signature),
      toFlag(body.detect_duplicate_file_hash, current.detect_duplicate_file_hash),
      toFlag(body.strict_student_name_match, current.strict_student_name_match),
      maxSubjectScore,
      minPassingAverage,
      averageTolerance,
      autoAuthenticThreshold,
      fraudFlagThreshold,
      body.issuer_declaration !== undefined ? String(body.issuer_declaration).trim() : current.issuer_declaration,
      req.user!.id,
      sid
    );

    const updated = getOrInitScannerConfig(sid);
    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'report_card_scanner_config',
      entityId: sid,
      action: 'SCANNER_CONFIG_UPDATED',
      details: updated as unknown as Record<string, unknown>,
      ipAddress: req.ip,
    });

    res.json({ ok: true, config: updated });
  }
);

reportCardScannerRouter.post(
  '/school/report-card-scanner/scan',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCANNER_VIEW_ROLES),
  upload.single('file'),
  async (req, res) => {
    const sid = req.effectiveSchoolId!;
    const body = req.body ?? {};
    const scanSource = ['UPLOAD', 'CAMERA', 'QR_CODE', 'ADMISSION_DOC'].includes(String(body.scanSource || '').toUpperCase())
      ? (String(body.scanSource).toUpperCase() as 'UPLOAD' | 'CAMERA' | 'QR_CODE' | 'ADMISSION_DOC')
      : req.file
        ? 'UPLOAD'
        : 'QR_CODE';

    let fileBuffer = req.file?.buffer;
    let originalFilename = req.file?.originalname;
    let mimeType = req.file?.mimetype;

    // Optional: scan an existing uploaded admission document directly by documentId
    const admissionDocumentId = body.documentId ? Number(body.documentId) : null;
    let admissionId = body.admissionId ? Number(body.admissionId) : null;
    if (!fileBuffer && admissionDocumentId) {
      const doc = db
        .prepare(`SELECT * FROM documents WHERE id = ? AND school_id = ?`)
        .get(admissionDocumentId, sid) as
        | { id: number; admission_id: number | null; stored_filename: string; original_filename: string; mime_type: string }
        | undefined;
      if (!doc) {
        res.status(404).json({ error: 'Admission document not found.' });
        return;
      }
      const p = resolveSafePrivatePath(DOCUMENTS_DIR, doc.stored_filename);
      if (!fs.existsSync(p)) {
        res.status(404).json({ error: 'Document file missing on disk.' });
        return;
      }
      fileBuffer = fs.readFileSync(p);
      originalFilename = doc.original_filename;
      mimeType = doc.mime_type;
      if (!admissionId && doc.admission_id) admissionId = doc.admission_id;
    }

    const enteredVerificationCode = body.verificationCode ? String(body.verificationCode).trim() : '';
    if (!fileBuffer && !enteredVerificationCode) {
      res.status(400).json({ error: 'Upload a report card image/PDF, capture from camera, or enter a verification/QR code.' });
      return;
    }

    let claimedSubjects: ExtractedSubjectScore[] | undefined;
    if (body.claimedSubjects) {
      try {
        const raw = typeof body.claimedSubjects === 'string' ? JSON.parse(body.claimedSubjects) : body.claimedSubjects;
        if (Array.isArray(raw)) claimedSubjects = raw as ExtractedSubjectScore[];
      } catch {
        // ignore invalid json
      }
    }

    try {
      const result = await analyzeAndVerifyReportCard({
        schoolId: sid,
        actorUserId: req.user!.id,
        scanSource,
        fileBuffer,
        originalFilename,
        mimeType,
        enteredVerificationCode,
        claimedStudentName: body.claimedStudentName ? String(body.claimedStudentName) : undefined,
        claimedAverage:
          body.claimedAverage !== undefined && body.claimedAverage !== '' && !Number.isNaN(Number(body.claimedAverage))
            ? Number(body.claimedAverage)
            : null,
        claimedSubjects,
        admissionId,
        studentId: body.studentId ? Number(body.studentId) : null,
        ipAddress: req.ip,
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  }
);

reportCardScannerRouter.patch(
  '/school/report-card-scanner/scans/:id/review',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCANNER_ADMIN_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const scanId = Number(req.params.id);
    const { reviewStatus, reviewNotes } = req.body ?? {};
    if (!['PENDING', 'CONFIRMED_LEGITIMATE', 'CONFIRMED_FRAUD'].includes(String(reviewStatus))) {
      res.status(400).json({ error: 'reviewStatus must be PENDING, CONFIRMED_LEGITIMATE, or CONFIRMED_FRAUD.' });
      return;
    }

    const existing = db
      .prepare(`SELECT id FROM report_card_scans WHERE id = ? AND school_id = ?`)
      .get(scanId, sid);
    if (!existing) {
      res.status(404).json({ error: 'Scan record not found.' });
      return;
    }

    db.prepare(
      `UPDATE report_card_scans SET
         review_status = ?,
         review_notes = COALESCE(NULLIF(?, ''), review_notes),
         reviewed_by = ?,
         reviewed_at = datetime('now')
       WHERE id = ? AND school_id = ?`
    ).run(String(reviewStatus), String(reviewNotes || '').trim(), req.user!.id, scanId, sid);

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'report_card_scan',
      entityId: scanId,
      action: `SCAN_REVIEW_${reviewStatus}`,
      details: { reviewNotes: String(reviewNotes || '').trim() },
      ipAddress: req.ip,
    });

    res.json({ ok: true, reviewStatus });
  }
);

reportCardScannerRouter.patch(
  '/school/report-card-scanner/records/:id/status',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCANNER_CONFIG_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const recordId = Number(req.params.id);
    const { status, reason } = req.body ?? {};
    if (!['VALID', 'REVOKED'].includes(String(status))) {
      res.status(400).json({ error: 'status must be VALID or REVOKED.' });
      return;
    }

    const existing = db
      .prepare(`SELECT id, verification_code FROM report_card_records WHERE id = ? AND school_id = ?`)
      .get(recordId, sid) as { id: number; verification_code: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Official report card record not found.' });
      return;
    }

    db.prepare(
      `UPDATE report_card_records SET status = ?, revoked_reason = ? WHERE id = ? AND school_id = ?`
    ).run(String(status), status === 'REVOKED' ? String(reason || 'Revoked by administrator').trim() : '', recordId, sid);

    logAudit({
      schoolId: sid,
      actorUserId: req.user!.id,
      entityType: 'report_card_record',
      entityId: recordId,
      action: status === 'REVOKED' ? 'REPORT_CARD_REVOKED' : 'REPORT_CARD_REINSTATED',
      details: { verificationCode: existing.verification_code, reason: reason || '' },
      ipAddress: req.ip,
    });

    res.json({ ok: true, status });
  }
);

reportCardScannerRouter.get(
  '/school/report-card-scanner/scans/:id/file',
  authenticate,
  requireSchoolContext,
  requireRoles(...SCANNER_VIEW_ROLES),
  (req, res) => {
    const sid = req.effectiveSchoolId!;
    const scanId = Number(req.params.id);
    const scan = db
      .prepare(`SELECT stored_filename, original_filename FROM report_card_scans WHERE id = ? AND school_id = ?`)
      .get(scanId, sid) as { stored_filename: string; original_filename: string } | undefined;

    if (!scan || !scan.stored_filename) {
      res.status(404).json({ error: 'Scanned file not found for this scan entry.' });
      return;
    }

    try {
      const filePath = resolveSafePrivatePath(SCANNER_DIR, scan.stored_filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Stored scan file missing on disk.' });
        return;
      }
      res.sendFile(filePath);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  }
);

// Public QR / Verification Code Check for Official Report Cards (respects school's allow_public_qr_verification)
reportCardScannerRouter.get('/public/verify-report-card/:code', (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  const row = db
    .prepare(
      `SELECT rcr.verification_code, rcr.term, rcr.weighted_average, rcr.total_coefficient,
              rcr.subject_count, rcr.snapshot_hash, rcr.document_sha256, rcr.status,
              rcr.revoked_reason, rcr.issued_at, rcr.school_id,
              sc.name AS school_name, sc.slug AS school_slug,
              st.full_name AS student_name, st.student_reg_no,
              c.name AS class_name, ay.name AS academic_year_name
       FROM report_card_records rcr
       JOIN schools sc ON sc.id = rcr.school_id
       JOIN students st ON st.id = rcr.student_id
       LEFT JOIN classes c ON c.id = rcr.class_id
       LEFT JOIN academic_years ay ON ay.id = rcr.academic_year_id
       WHERE rcr.verification_code = ?`
    )
    .get(code) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ verified: false, error: 'Report card verification code not found in official ledger.' });
    return;
  }

  const cfg = getOrInitScannerConfig(Number(row.school_id));
  if (!cfg.allow_public_qr_verification) {
    res.status(403).json({
      verified: false,
      error: 'Public report card verification is restricted by this school. Contact the school registrar.',
    });
    return;
  }

  res.json({
    verified: row.status === 'VALID',
    reportCard: {
      verification_code: row.verification_code,
      status: row.status,
      revoked_reason: row.revoked_reason,
      school_name: row.school_name,
      school_slug: row.school_slug,
      student_name: row.student_name,
      student_reg_no: row.student_reg_no,
      class_name: row.class_name,
      academic_year_name: row.academic_year_name,
      term: row.term,
      weighted_average: row.weighted_average,
      total_coefficient: row.total_coefficient,
      subject_count: row.subject_count,
      snapshot_hash: row.snapshot_hash,
      document_sha256: row.document_sha256,
      issued_at: row.issued_at,
    },
  });
});
