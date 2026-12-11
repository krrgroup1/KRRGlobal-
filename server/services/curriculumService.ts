import crypto from 'crypto';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { db } from '../db.ts';

export const STARTER_TECHNICAL_TRADES = [
  { code: 'BC', nameEn: 'Building Construction', nameFr: 'Bâtiment et Travaux Publics', practicalFocus: 'Masonry, Blueprints & Site Survey' },
  { code: 'MM', nameEn: 'Moto Mechanic', nameFr: 'Mécanique Moto', practicalFocus: 'Two-Stroke & Four-Stroke Engine Servicing' },
  { code: 'EPS', nameEn: 'Electrical Power Systems', nameFr: 'Électrotechnique / Systèmes Électriques', practicalFocus: 'Wiring, Circuit Protection & Motors' },
  { code: 'BT', nameEn: 'Bespoke Tailoring', nameFr: 'Couture Sur Mesure / Industrie d’Habillement', practicalFocus: 'Pattern Drafting & Garment Assembly' },
  { code: 'WELD', nameEn: 'Welding and Fabrication', nameFr: 'Soudure et Chaudronnerie', practicalFocus: 'Arc, MIG/TIG Welding & Metalwork' },
  { code: 'PLB', nameEn: 'Plumbing', nameFr: 'Plomberie et Installation Sanitaire', practicalFocus: 'Pipe Fitting & Sanitary Systems' },
  { code: 'CARP', nameEn: 'Carpentry and Joinery', nameFr: 'Menuiserie et Ébénisterie', practicalFocus: 'Woodwork, Joinery & Furniture' },
  { code: 'AUTO', nameEn: 'Automobile Mechanics', nameFr: 'Mécanique Automobile', practicalFocus: 'Diagnostics, Transmission & Braking' },
  { code: 'ICT', nameEn: 'Information and Communication Technology', nameFr: 'Technologies de l’Information et de la Communication', practicalFocus: 'Networking, Software & Hardware Labs' },
  { code: 'ELT', nameEn: 'Electronics', nameFr: 'Électronique', practicalFocus: 'PCB Assembly, Microcontrollers & Testing' },
  { code: 'REFR', nameEn: 'Refrigeration and Air Conditioning', nameFr: 'Froid et Climatisation', practicalFocus: 'HVAC Installation & Compressor Servicing' },
  { code: 'DRA', nameEn: 'Technical Drawing', nameFr: 'Dessin Technique / DAO', practicalFocus: 'CAD Drafting & Orthographic Projection' },
  { code: 'MASON', nameEn: 'Masonry', nameFr: 'Maçonnerie', practicalFocus: 'Bricklaying, Concrete & Structural Finishing' },
] as const;

export const STARTER_GENERAL_STREAMS = [
  {
    systemCode: 'ANGLOPHONE' as const,
    pathwayType: 'GENERAL' as const,
    streamCategory: 'STREAM' as const,
    code: 'SCI',
    nameEn: 'Science Stream',
    nameFr: 'Filière Scientifique',
    descriptionEn: 'Mathematics, Physics, Chemistry, Biology and Further Sciences.',
    descriptionFr: 'Mathématiques, Physique, Chimie, Biologie.',
    minElectives: 0,
    maxElectives: 3,
  },
  {
    systemCode: 'ANGLOPHONE' as const,
    pathwayType: 'GENERAL' as const,
    streamCategory: 'STREAM' as const,
    code: 'ARTS',
    nameEn: 'Arts Stream',
    nameFr: 'Filière Littéraire / Arts',
    descriptionEn: 'Literature, History, Geography, Economics and Languages.',
    descriptionFr: 'Littérature, Histoire, Géographie, Langues.',
    minElectives: 0,
    maxElectives: 3,
  },
  {
    systemCode: 'ANGLOPHONE' as const,
    pathwayType: 'GENERAL' as const,
    streamCategory: 'STREAM' as const,
    code: 'COMM',
    nameEn: 'Commercial / Business Studies',
    nameFr: 'Filière Commerciale et Gestion',
    descriptionEn: 'Accounting, Commerce, Economics and Business Mathematics.',
    descriptionFr: 'Comptabilité, Commerce, Économie.',
    minElectives: 0,
    maxElectives: 3,
  },
  {
    systemCode: 'FRANCOPHONE' as const,
    pathwayType: 'GENERAL' as const,
    streamCategory: 'SERIES' as const,
    code: 'SERIE_C',
    nameEn: 'Série Scientifique (C / D)',
    nameFr: 'Série Scientifique',
    descriptionEn: 'Mathématiques, Sciences Physiques, SVT et Informatique.',
    descriptionFr: 'Mathématiques, Sciences Physiques, SVT et Informatique.',
    minElectives: 0,
    maxElectives: 2,
  },
  {
    systemCode: 'FRANCOPHONE' as const,
    pathwayType: 'GENERAL' as const,
    streamCategory: 'SERIES' as const,
    code: 'SERIE_A',
    nameEn: 'Série Littéraire (A4)',
    nameFr: 'Série Littéraire',
    descriptionEn: 'Français, Philosophie, Histoire-Géographie, Langues Vivantes.',
    descriptionFr: 'Français, Philosophie, Histoire-Géographie, Langues Vivantes.',
    minElectives: 0,
    maxElectives: 2,
  },
  {
    systemCode: 'FRANCOPHONE' as const,
    pathwayType: 'GENERAL' as const,
    streamCategory: 'SERIES' as const,
    code: 'SERIE_SES',
    nameEn: 'Série Économique et Sociale (SES)',
    nameFr: 'Série Économique et Sociale',
    descriptionEn: 'Économie, Comptabilité, Mathématiques Appliquées et Droit.',
    descriptionFr: 'Économie, Comptabilité, Mathématiques Appliquées et Droit.',
    minElectives: 0,
    maxElectives: 2,
  },
] as const;

export interface ResolvedCurriculumRow {
  assignment_id: number;
  subject_id: number;
  subject_name: string;
  subject_name_en: string;
  subject_name_fr: string;
  subject_code: string;
  subject_type: string;
  department: string;
  is_compulsory: number;
  elective_group_id: number | null;
  elective_group_name: string | null;
  group_min_select: number | null;
  group_max_select: number | null;
  prerequisite_subject_id: number | null;
  prerequisite_subject_name: string | null;
  coefficient: number;
  credit_hours: number;
  ca_weight_pct: number;
  practical_weight_pct: number;
  exam_weight_pct: number;
  has_practical: number;
  exam_format: string;
  curriculum_version_id: number | null;
  specificity_rank: number;
}

export function resolveCurriculumForTarget(params: {
  schoolId: number;
  academicYearId: number;
  classId?: number | null;
  tradeId?: number | null;
  streamId?: number | null;
  educationSystem?: string;
  pathwayType?: string;
}): ResolvedCurriculumRow[] {
  const { schoolId, academicYearId, classId, tradeId, streamId, educationSystem, pathwayType } = params;

  const raw = db
    .prepare(
      `SELECT csa.id AS assignment_id, csa.subject_id, csa.is_compulsory, csa.elective_group_id,
              csa.prerequisite_subject_id, csa.coefficient, csa.credit_hours,
              csa.ca_weight_pct, csa.practical_weight_pct, csa.exam_weight_pct,
              csa.has_practical, csa.exam_format, csa.curriculum_version_id,
              csa.class_id, csa.trade_id, csa.stream_id, csa.education_system, csa.pathway_type,
              s.name AS subject_name, s.name_en AS subject_name_en, s.name_fr AS subject_name_fr,
              s.code AS subject_code, s.subject_type, s.department,
              seg.name_en AS elective_group_name, seg.min_select AS group_min_select, seg.max_select AS group_max_select,
              ps.name AS prerequisite_subject_name
       FROM class_subject_assignments csa
       JOIN subjects s ON s.id = csa.subject_id
       LEFT JOIN subject_elective_groups seg ON seg.id = csa.elective_group_id
       LEFT JOIN subjects ps ON ps.id = csa.prerequisite_subject_id
       WHERE csa.school_id = ? AND csa.academic_year_id = ? AND csa.is_active = 1 AND COALESCE(s.is_active, 1) = 1
       ORDER BY csa.is_compulsory DESC, s.name ASC`
    )
    .all(schoolId, academicYearId) as Array<
    ResolvedCurriculumRow & {
      class_id: number | null;
      trade_id: number | null;
      stream_id: number | null;
      education_system: string;
      pathway_type: string;
    }
  >;

  const matchedBySubject = new Map<number, ResolvedCurriculumRow>();

  for (const row of raw) {
    // System/pathway check if declared on assignment
    if (row.education_system && educationSystem && row.education_system !== educationSystem) continue;
    if (row.pathway_type && pathwayType && row.pathway_type !== pathwayType) continue;

    // Trade / stream / class specificity
    if (row.trade_id && row.trade_id !== (tradeId ?? null)) continue;
    if (row.stream_id && row.stream_id !== (streamId ?? null)) continue;
    if (row.class_id && row.class_id !== (classId ?? null)) continue;

    // Must match at least one explicit scope or match general system/pathway if class/trade/stream are null
    let rank = 0;
    if (row.class_id && row.class_id === classId) rank += 4;
    if (row.trade_id && row.trade_id === tradeId) rank += 2;
    if (row.stream_id && row.stream_id === streamId) rank += 2;
    if (rank === 0 && !educationSystem && !pathwayType) continue;

    const existing = matchedBySubject.get(row.subject_id);
    if (!existing || rank >= existing.specificity_rank) {
      matchedBySubject.set(row.subject_id, {
        ...row,
        subject_name_en: row.subject_name_en || row.subject_name,
        subject_name_fr: row.subject_name_fr || row.subject_name,
        specificity_rank: rank,
      });
    }
  }

  return Array.from(matchedBySubject.values()).sort((a, b) => {
    if (a.is_compulsory !== b.is_compulsory) return b.is_compulsory - a.is_compulsory;
    return a.subject_name.localeCompare(b.subject_name);
  });
}

export function enrolStudentIntoCurriculumSubjects(params: {
  schoolId: number;
  studentId: number;
  academicYearId: number;
  classId: number;
  tradeId?: number | null;
  streamId?: number | null;
  educationSystem?: string;
  pathwayType?: string;
  selectedElectiveIds?: number[];
}): { enrolledSubjects: number; rejectedReason?: string } {
  const {
    schoolId,
    studentId,
    academicYearId,
    classId,
    tradeId,
    streamId,
    educationSystem,
    pathwayType,
    selectedElectiveIds = [],
  } = params;

  const curriculum = resolveCurriculumForTarget({
    schoolId,
    academicYearId,
    classId,
    tradeId,
    streamId,
    educationSystem,
    pathwayType,
  });

  if (curriculum.length === 0) {
    return { enrolledSubjects: 0 };
  }

  // Validate stream elective limits if applicable
  if (streamId && selectedElectiveIds.length > 0) {
    const stream = db
      .prepare(`SELECT min_electives, max_electives FROM education_streams WHERE id = ? AND school_id = ?`)
      .get(streamId, schoolId) as { min_electives: number; max_electives: number } | undefined;
    if (stream && selectedElectiveIds.length > stream.max_electives) {
      return {
        enrolledSubjects: 0,
        rejectedReason: `Maximum ${stream.max_electives} elective subject(s) permitted for this stream/series.`,
      };
    }
  }

  // Validate group limits
  const groupCounts = new Map<number, { count: number; min: number; max: number; name: string }>();
  for (const c of curriculum) {
    if (c.is_compulsory === 0 && c.elective_group_id && selectedElectiveIds.includes(c.subject_id)) {
      const prev = groupCounts.get(c.elective_group_id) ?? {
        count: 0,
        min: c.group_min_select ?? 0,
        max: c.group_max_select ?? 99,
        name: c.elective_group_name || 'Elective Group',
      };
      prev.count += 1;
      groupCounts.set(c.elective_group_id, prev);
    }
  }
  for (const g of groupCounts.values()) {
    if (g.count > g.max) {
      return {
        enrolledSubjects: 0,
        rejectedReason: `Elective group "${g.name}" allows at most ${g.max} selection(s).`,
      };
    }
  }

  const upsert = db.prepare(
    `INSERT INTO student_subject_enrolments (
      school_id, student_id, academic_year_id, class_id, subject_id, assignment_id,
      curriculum_version_id, enrolment_type, subject_name_snapshot, subject_code_snapshot,
      coefficient_snapshot, ca_weight_pct, practical_weight_pct, exam_weight_pct, has_practical, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')
    ON CONFLICT(school_id, student_id, academic_year_id, subject_id) DO UPDATE SET
      class_id = excluded.class_id,
      assignment_id = excluded.assignment_id,
      enrolment_type = excluded.enrolment_type,
      coefficient_snapshot = excluded.coefficient_snapshot,
      ca_weight_pct = excluded.ca_weight_pct,
      practical_weight_pct = excluded.practical_weight_pct,
      exam_weight_pct = excluded.exam_weight_pct,
      has_practical = excluded.has_practical,
      status = 'ACTIVE'`
  );

  let enrolledSubjects = 0;
  for (const c of curriculum) {
    const isCompulsory = c.is_compulsory === 1;
    const isSelectedElective = !isCompulsory && selectedElectiveIds.includes(c.subject_id);
    if (!isCompulsory && !isSelectedElective) continue;

    upsert.run(
      schoolId,
      studentId,
      academicYearId,
      classId,
      c.subject_id,
      c.assignment_id,
      c.curriculum_version_id,
      isCompulsory ? 'COMPULSORY' : 'ELECTIVE',
      c.subject_name,
      c.subject_code,
      c.coefficient,
      c.ca_weight_pct,
      c.practical_weight_pct,
      c.exam_weight_pct,
      c.has_practical
    );
    enrolledSubjects += 1;
  }

  return { enrolledSubjects };
}

export async function generateCurriculumPdfBuffer(params: {
  schoolName: string;
  academicYearName: string;
  title: string;
  rows: Array<{
    scopeLabel: string;
    systemCode: string;
    subjectCode: string;
    subjectName: string;
    typeLabel: string;
    coefficient: number;
    weightsLabel: string;
  }>;
}): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    const width = doc.page.width - 80;
    doc.rect(40, 40, width, 58).fill('#0F2942');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14).text(params.schoolName, 54, 52);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#E2E8F0')
      .text(`${params.title} · Academic Year: ${params.academicYearName}`, 54, 72);

    let y = 114;
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155');
    doc.text('Trade / Stream / Class', 40, y);
    doc.text('System', 175, y);
    doc.text('Code', 235, y);
    doc.text('Subject', 280, y);
    doc.text('Type', 395, y);
    doc.text('Coef', 450, y, { width: 30, align: 'right' });
    doc.text('Weights', 485, y, { width: 70, align: 'right' });
    y += 14;
    doc.moveTo(40, y).lineTo(40 + width, y).stroke('#CBD5E1');
    y += 7;

    for (const r of params.rows) {
      if (y > doc.page.height - 65) {
        doc.addPage();
        y = 48;
      }
      doc.font('Helvetica').fontSize(7.8).fillColor('#0F172A');
      doc.text(r.scopeLabel, 40, y, { width: 130 });
      doc.text(r.systemCode, 175, y, { width: 55 });
      doc.text(r.subjectCode, 235, y, { width: 42 });
      doc.text(r.subjectName, 280, y, { width: 112 });
      doc.text(r.typeLabel, 395, y, { width: 52 });
      doc.font('Helvetica-Bold').text(String(r.coefficient), 450, y, { width: 30, align: 'right' });
      doc.font('Helvetica').text(r.weightsLabel, 485, y, { width: 70, align: 'right' });
      y += 20;
    }

    doc.end();
  });
}

export interface ReportCardRowInput {
  subjectId?: number;
  subjectCode: string;
  subjectName: string;
  enrolmentType: string;
  coefficient: number;
  caScore: number;
  classTestScore?: number;
  assignmentScore?: number;
  practicalScore: number;
  examScore: number;
  totalScore: number;
  maxScore?: number;
  percentage?: number;
  weightedScore: number;
  gradeLetter: string;
  remarks?: string;
}

export function upsertOfficialReportCardRecord(params: {
  schoolId: number;
  studentId: number;
  academicYearId: number | null;
  classId: number | null;
  term: string;
  weightedAverage: number;
  totalCoefficient: number;
  rows: ReportCardRowInput[];
  actorUserId?: number | null;
  baseUrl?: string;
}): {
  recordId: number;
  verificationCode: string;
  qrPayload: string;
  snapshotHash: string;
  status: string;
} | null {
  if (!params.academicYearId) return null;

  const existing = db
    .prepare(
      `SELECT id, verification_code, status FROM report_card_records
       WHERE school_id = ? AND student_id = ? AND academic_year_id = ? AND term = ?`
    )
    .get(params.schoolId, params.studentId, params.academicYearId, params.term) as
    | { id: number; verification_code: string; status: string }
    | undefined;

  const verificationCode =
    existing?.verification_code ||
    `KRR-RC-${params.schoolId}-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const cleanBase = (params.baseUrl || process.env.APP_URL || 'https://krr-global.app').replace(/\/$/, '');
  const qrPayload = `${cleanBase}/?verify=${encodeURIComponent(verificationCode)}`;

  const canonicalSnapshot = JSON.stringify({
    schoolId: params.schoolId,
    studentId: params.studentId,
    academicYearId: params.academicYearId,
    classId: params.classId,
    term: params.term,
    weightedAverage: Number(params.weightedAverage.toFixed(2)),
    totalCoefficient: Number(params.totalCoefficient.toFixed(2)),
    rows: params.rows.map((r) => ({
      code: r.subjectCode,
      name: r.subjectName,
      coef: r.coefficient,
      ca: r.caScore,
      prac: r.practicalScore,
      exam: r.examScore,
      total: r.totalScore,
      weighted: r.weightedScore,
      grade: r.gradeLetter,
    })),
  });
  const snapshotHash = crypto.createHash('sha256').update(canonicalSnapshot).digest('hex');

  if (existing) {
    db.prepare(
      `UPDATE report_card_records SET
         class_id = ?,
         qr_payload = ?,
         snapshot_json = ?,
         snapshot_hash = ?,
         weighted_average = ?,
         total_coefficient = ?,
         subject_count = ?
       WHERE id = ?`
    ).run(
      params.classId,
      qrPayload,
      canonicalSnapshot,
      snapshotHash,
      params.weightedAverage,
      params.totalCoefficient,
      params.rows.length,
      existing.id
    );
    return {
      recordId: existing.id,
      verificationCode,
      qrPayload,
      snapshotHash,
      status: existing.status,
    };
  }

  const ins = db
    .prepare(
      `INSERT INTO report_card_records (
        school_id, student_id, academic_year_id, class_id, term, verification_code,
        qr_payload, snapshot_json, snapshot_hash, weighted_average, total_coefficient,
        subject_count, status, issued_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'VALID', ?)`
    )
    .run(
      params.schoolId,
      params.studentId,
      params.academicYearId,
      params.classId,
      params.term,
      verificationCode,
      qrPayload,
      canonicalSnapshot,
      snapshotHash,
      params.weightedAverage,
      params.totalCoefficient,
      params.rows.length,
      params.actorUserId ?? null
    );

  return {
    recordId: Number(ins.lastInsertRowid),
    verificationCode,
    qrPayload,
    snapshotHash,
    status: 'VALID',
  };
}

export async function generateReportCardPdfBuffer(params: {
  schoolName: string;
  schoolSlogan?: string;
  schoolContact?: string;
  signatoryName?: string;
  signatoryTitle?: string;
  studentName: string;
  studentRegNo: string;
  className: string;
  academicYearName: string;
  tradeOrStreamLabel: string;
  term: string;
  weightedAverage: number;
  totalCoefficient: number;
  verificationCode?: string;
  qrPayload?: string;
  snapshotHash?: string;
  issuerDeclaration?: string;
  rows: ReportCardRowInput[];
}): Promise<Buffer> {
  const qrBuffer = params.qrPayload
    ? await QRCode.toBuffer(params.qrPayload, {
        type: 'png',
        width: 110,
        margin: 1,
        color: { dark: '#0F2942', light: '#FFFFFF' },
      })
    : null;

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    const width = doc.page.width - 80;
    doc.rect(40, 40, width, 68).fill('#0F2942');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14).text(params.schoolName, 54, 50);
    doc
      .font('Helvetica')
      .fontSize(8.8)
      .fillColor('#E2E8F0')
      .text(
        `Official Academic Report Card · ${params.term} · ${params.academicYearName}${params.schoolSlogan ? ` — ${params.schoolSlogan}` : ''}`,
        54,
        70,
        { width: width - 28 }
      );
    if (params.schoolContact) {
      doc.fontSize(7.6).fillColor('#CBD5E1').text(params.schoolContact, 54, 86, { width: width - 28 });
    }

    let y = 122;
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text(`Student: ${params.studentName} (${params.studentRegNo})`, 40, y);
    y += 15;
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#334155')
      .text(`Class: ${params.className}  ·  Track/Specialisation: ${params.tradeOrStreamLabel || 'Standard'}`, 40, y);
    y += 22;

    doc.font('Helvetica-Bold').fontSize(7.6).fillColor('#334155');
    doc.text('Subject', 40, y);
    doc.text('Coef', 202, y, { width: 26, align: 'right' });
    doc.text('CA', 232, y, { width: 28, align: 'right' });
    doc.text('Test', 262, y, { width: 28, align: 'right' });
    doc.text('Asg', 292, y, { width: 28, align: 'right' });
    doc.text('Prac', 322, y, { width: 28, align: 'right' });
    doc.text('Exam', 352, y, { width: 28, align: 'right' });
    doc.text('Total/20', 384, y, { width: 40, align: 'right' });
    doc.text('%', 426, y, { width: 32, align: 'right' });
    doc.text('Wtd', 460, y, { width: 38, align: 'right' });
    doc.text('Grd', 502, y, { width: 22, align: 'right' });
    doc.text('Remark', 526, y, { width: 29, align: 'right' });
    y += 13;
    doc.moveTo(40, y).lineTo(40 + width, y).stroke('#CBD5E1');
    y += 8;

    for (const r of params.rows) {
      if (y > doc.page.height - 155) {
        doc.addPage();
        y = 48;
      }
      const pct = r.percentage !== undefined ? r.percentage : Number(((r.totalScore / (r.maxScore || 20)) * 100).toFixed(1));
      doc.font('Helvetica').fontSize(7.8).fillColor('#0F172A');
      doc.text(`${r.subjectCode} — ${r.subjectName}`, 40, y, { width: 158 });
      doc.text(String(r.coefficient), 202, y, { width: 26, align: 'right' });
      doc.text(r.caScore.toFixed(1), 232, y, { width: 28, align: 'right' });
      doc.text((r.classTestScore ?? 0).toFixed(1), 262, y, { width: 28, align: 'right' });
      doc.text((r.assignmentScore ?? 0).toFixed(1), 292, y, { width: 28, align: 'right' });
      doc.text(r.practicalScore.toFixed(1), 322, y, { width: 28, align: 'right' });
      doc.text(r.examScore.toFixed(1), 352, y, { width: 28, align: 'right' });
      doc.font('Helvetica-Bold').text(r.totalScore.toFixed(2), 384, y, { width: 40, align: 'right' });
      doc.font('Helvetica').text(`${pct.toFixed(0)}%`, 426, y, { width: 32, align: 'right' });
      doc.text(r.weightedScore.toFixed(2), 460, y, { width: 38, align: 'right' });
      doc.font('Helvetica-Bold').text(r.gradeLetter, 502, y, { width: 22, align: 'right' });
      doc.font('Helvetica').fontSize(7).fillColor('#475569').text((r.remarks || '').slice(0, 12), 526, y, { width: 29, align: 'right' });
      y += 19;
    }

    const overallPct = Number(((params.weightedAverage / 20) * 100).toFixed(1));
    y += 10;
    doc.moveTo(40, y).lineTo(40 + width, y).stroke('#94A3B8');
    y += 12;
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#0F2942')
      .text(
        `Total Coefficient: ${params.totalCoefficient.toFixed(1)}    |    Term Weighted Average: ${params.weightedAverage.toFixed(2)} / 20 (${overallPct}%)`,
        40,
        y
      );

    // Teacher comments & remarks summary (when provided)
    const remarked = params.rows.filter((r) => r.remarks && r.remarks.trim());
    if (remarked.length > 0) {
      y += 20;
      if (y > doc.page.height - 150) {
        doc.addPage();
        y = 48;
      }
      doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#0F172A').text('Subject Teacher Comments:', 40, y);
      y += 12;
      doc.font('Helvetica').fontSize(7.6).fillColor('#334155');
      for (const r of remarked.slice(0, 6)) {
        doc.text(`• ${r.subjectCode}: ${r.remarks}`, 46, y, { width: width - 12 });
        y += 11;
      }
    }

    // Cryptographic Anti-Fraud Verification + Signatory Block
    if (y > doc.page.height - 140) {
      doc.addPage();
      y = 50;
    } else {
      y += 22;
    }

    if (params.verificationCode) {
      doc.rect(40, y, width, 92).fillAndStroke('#F8FAFC', '#CBD5E1');
      if (qrBuffer) {
        doc.image(qrBuffer, 50, y + 12, { width: 68, height: 68 });
      }
      const textX = qrBuffer ? 130 : 52;
      doc
        .fillColor('#0F2942')
        .font('Helvetica-Bold')
        .fontSize(8.8)
        .text(`OFFICIAL ANTI-FRAUD VERIFICATION CODE: ${params.verificationCode}`, textX, y + 12);
      if (params.snapshotHash) {
        doc
          .fillColor('#475569')
          .font('Helvetica')
          .fontSize(7.4)
          .text(`Integrity Digest (SHA-256): ${params.snapshotHash.slice(0, 32)}…`, textX, y + 26);
      }
      doc
        .fillColor('#334155')
        .font('Helvetica')
        .fontSize(7.6)
        .text(
          params.issuerDeclaration ||
            'Verify this report card authenticity by scanning the QR code or entering the verification code on the school portal.',
          textX,
          y + 40,
          { width: width - (textX - 40) - 165 }
        );
      if (params.signatoryName || params.signatoryTitle) {
        const sigX = 40 + width - 150;
        doc.moveTo(sigX, y + 52).lineTo(sigX + 135, y + 52).stroke('#94A3B8');
        doc
          .font('Helvetica-Bold')
          .fontSize(7.8)
          .fillColor('#0F2942')
          .text(params.signatoryName || 'School Principal', sigX, y + 57, { width: 135, align: 'center' });
        doc
          .font('Helvetica')
          .fontSize(7)
          .fillColor('#475569')
          .text(params.signatoryTitle || 'Authorized Signatory', sigX, y + 68, { width: 135, align: 'center' });
      }
    }

    doc.end();
  });
}
