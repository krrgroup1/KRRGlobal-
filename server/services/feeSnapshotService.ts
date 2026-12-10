import crypto from 'crypto';
import PDFDocument from 'pdfkit';
import { db } from '../db.ts';

export const FEE_CATEGORIES = [
  'REGISTRATION',
  'RE_REGISTRATION',
  'ADMISSION_APPLICATION',
  'LATE_REGISTRATION',
  'TUITION',
  'EXAMINATION',
  'PRACTICAL_WORKSHOP',
  'LABORATORY',
  'DEVELOPMENT',
  'LIBRARY',
  'ICT_COMPUTER',
  'SPORTS',
  'UNIFORM',
  'TEXTBOOKS',
  'TRANSPORT',
  'BOARDING',
  'OTHER',
] as const;

export const CAMEROON_PATHWAY_PRESETS = {
  ANGLOPHONE_TECHNICAL: {
    systemCode: 'ANGLOPHONE' as const,
    pathwayType: 'TECHNICAL' as const,
    code: 'TECH_ANGLOPHONE',
    nameEn: 'Technical Education — Anglophone System',
    nameFr: 'Enseignement Technique — Système Anglophone',
    levels: [
      { code: 'TECH-EN-Y1', nameEn: 'Year 1', nameFr: 'Year 1 (Technique Anglophone)', section: 'Technical', order: 101, exam: 'School Promotion' },
      { code: 'TECH-EN-Y2', nameEn: 'Year 2', nameFr: 'Year 2 (Technique Anglophone)', section: 'Technical', order: 102, exam: 'School Promotion' },
      { code: 'TECH-EN-Y3', nameEn: 'Year 3', nameFr: 'Year 3 (Technique Anglophone)', section: 'Technical', order: 103, exam: 'School Promotion' },
      { code: 'TECH-EN-Y4', nameEn: 'Year 4', nameFr: 'Year 4 (Technique Anglophone)', section: 'Technical', order: 104, exam: 'Intermediate Technical' },
      { code: 'TECH-EN-Y5', nameEn: 'Year 5', nameFr: 'Year 5 (Technique Anglophone)', section: 'Technical', order: 105, exam: 'GCE Technical Ordinary Level' },
      { code: 'TECH-EN-Y6', nameEn: 'Year 6', nameFr: 'Year 6 (Technique Anglophone)', section: 'Technical', order: 106, exam: 'Lower Technical Advanced' },
      { code: 'TECH-EN-Y7', nameEn: 'Year 7', nameFr: 'Year 7 (Technique Anglophone)', section: 'Technical', order: 107, exam: 'GCE Technical Advanced Level' },
    ],
  },
  FRANCOPHONE_TECHNICAL: {
    systemCode: 'FRANCOPHONE' as const,
    pathwayType: 'TECHNICAL' as const,
    code: 'TECH_FRANCOPHONE',
    nameEn: 'Technical Education — Francophone System',
    nameFr: 'Enseignement Technique — Système Francophone',
    levels: [
      { code: 'TECH-FR-1A', nameEn: 'Première Année (Technical)', nameFr: 'Première Année', section: 'Technique', order: 201, exam: 'Passage' },
      { code: 'TECH-FR-2A', nameEn: 'Deuxième Année (Technical)', nameFr: 'Deuxième Année', section: 'Technique', order: 202, exam: 'Passage' },
      { code: 'TECH-FR-3A', nameEn: 'Troisième Année (Technical)', nameFr: 'Troisième Année', section: 'Technique', order: 203, exam: 'Passage' },
      { code: 'TECH-FR-4A', nameEn: 'Quatrième Année (Technical)', nameFr: 'Quatrième Année', section: 'Technique', order: 204, exam: 'CAP / BEPC Technique' },
      { code: 'TECH-FR-PROB', nameEn: 'Première Année de Probatoire', nameFr: 'Première Année de Probatoire', section: 'Technique', order: 205, exam: 'Probatoire Technique / BT' },
      { code: 'TECH-FR-TLE', nameEn: 'Terminale Technique', nameFr: 'Terminale', section: 'Technique', order: 206, exam: 'Baccalauréat Technique / BT' },
    ],
  },
  ANGLOPHONE_GENERAL: {
    systemCode: 'ANGLOPHONE' as const,
    pathwayType: 'GENERAL' as const,
    code: 'GEN_ANGLOPHONE',
    nameEn: 'General Education — Anglophone System',
    nameFr: 'Enseignement Général — Système Anglophone',
    levels: [
      { code: 'GEN-EN-F1', nameEn: 'Form 1', nameFr: 'Form 1', section: 'General', order: 301, exam: 'Internal Promotion' },
      { code: 'GEN-EN-F2', nameEn: 'Form 2', nameFr: 'Form 2', section: 'General', order: 302, exam: 'Internal Promotion' },
      { code: 'GEN-EN-F3', nameEn: 'Form 3', nameFr: 'Form 3', section: 'General', order: 303, exam: 'Internal Promotion' },
      { code: 'GEN-EN-F4', nameEn: 'Form 4', nameFr: 'Form 4', section: 'General', order: 304, exam: 'Internal Promotion' },
      { code: 'GEN-EN-F5', nameEn: 'Form 5', nameFr: 'Form 5', section: 'General', order: 305, exam: 'GCE Ordinary Level' },
      { code: 'GEN-EN-LS', nameEn: 'Lower Sixth', nameFr: 'Lower Sixth', section: 'General', order: 306, exam: 'Internal Promotion' },
      { code: 'GEN-EN-US', nameEn: 'Upper Sixth', nameFr: 'Upper Sixth', section: 'General', order: 307, exam: 'GCE Advanced Level' },
    ],
  },
  FRANCOPHONE_GENERAL: {
    systemCode: 'FRANCOPHONE' as const,
    pathwayType: 'GENERAL' as const,
    code: 'GEN_FRANCOPHONE',
    nameEn: 'General Education — Francophone System',
    nameFr: 'Enseignement Général — Système Francophone',
    levels: [
      { code: 'GEN-FR-6E', nameEn: '6ème', nameFr: '6ème', section: 'Général', order: 401, exam: 'Passage' },
      { code: 'GEN-FR-5E', nameEn: '5ème', nameFr: '5ème', section: 'Général', order: 402, exam: 'Passage' },
      { code: 'GEN-FR-4E', nameEn: '4ème', nameFr: '4ème', section: 'Général', order: 403, exam: 'Passage' },
      { code: 'GEN-FR-3E', nameEn: '3ème', nameFr: '3ème', section: 'Général', order: 404, exam: 'BEPC' },
      { code: 'GEN-FR-2DE', nameEn: 'Seconde', nameFr: 'Seconde', section: 'Général', order: 405, exam: 'Passage' },
      { code: 'GEN-FR-1RE', nameEn: 'Première', nameFr: 'Première', section: 'Général', order: 406, exam: 'Probatoire' },
      { code: 'GEN-FR-TLE', nameEn: 'Terminale', nameFr: 'Terminale', section: 'Général', order: 407, exam: 'Baccalauréat' },
    ],
  },
} as const;

export type PresetKey = keyof typeof CAMEROON_PATHWAY_PRESETS;

export function seedEducationPreset(params: {
  schoolId: number;
  academicYearId: number;
  presetKey: PresetKey;
}): { pathwayId: number; createdCount: number; classes: Array<{ id: number; name: string }> } {
  const { schoolId, academicYearId, presetKey } = params;
  const preset = CAMEROON_PATHWAY_PRESETS[presetKey];

  return db.transaction(() => {
    db.prepare(
      `INSERT OR IGNORE INTO education_systems (school_id, code, name_en, name_fr, is_active)
       VALUES (?, ?, ?, ?, 1)`
    ).run(
      schoolId,
      preset.systemCode,
      preset.systemCode === 'ANGLOPHONE' ? 'Anglophone Education System' : 'Francophone Education System',
      preset.systemCode === 'ANGLOPHONE' ? 'Système Éducatif Anglophone' : 'Système Éducatif Francophone'
    );

    db.prepare(
      `INSERT OR IGNORE INTO education_pathways (school_id, system_code, pathway_type, code, name_en, name_fr, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    ).run(schoolId, preset.systemCode, preset.pathwayType, preset.code, preset.nameEn, preset.nameFr);

    const pathway = db
      .prepare(`SELECT id FROM education_pathways WHERE school_id = ? AND code = ?`)
      .get(schoolId, preset.code) as { id: number };

    let createdCount = 0;
    const insertedOrExisting: Array<{ id: number; name: string }> = [];

    const insertCls = db.prepare(
      `INSERT OR IGNORE INTO classes (
        school_id, academic_year_id, name, section, level_order, min_promotion_average,
        education_system, pathway_type, pathway_id, level_code, name_en, name_fr,
        exam_category, admission_eligible, is_active
      ) VALUES (?, ?, ?, ?, ?, 10.0, ?, ?, ?, ?, ?, ?, ?, 1, 1)`
    );

    const createdByCode = new Map<string, number>();

    for (const lvl of preset.levels) {
      const displayName = preset.systemCode === 'FRANCOPHONE' ? lvl.nameFr : lvl.nameEn;
      const res = insertCls.run(
        schoolId,
        academicYearId,
        displayName,
        lvl.section,
        lvl.order,
        preset.systemCode,
        preset.pathwayType,
        pathway.id,
        lvl.code,
        lvl.nameEn,
        lvl.nameFr,
        lvl.exam
      );
      if (res.changes > 0) createdCount += 1;

      const row = db
        .prepare(`SELECT id, name FROM classes WHERE school_id = ? AND academic_year_id = ? AND name = ? AND section = ?`)
        .get(schoolId, academicYearId, displayName, lvl.section) as { id: number; name: string } | undefined;

      if (row) {
        createdByCode.set(lvl.code, row.id);
        insertedOrExisting.push(row);
      }
    }

    // Link progression rules sequentially where not already set
    for (let i = 0; i < preset.levels.length - 1; i += 1) {
      const currId = createdByCode.get(preset.levels[i].code);
      const nextId = createdByCode.get(preset.levels[i + 1].code);
      if (currId && nextId) {
        db.prepare(`UPDATE classes SET next_class_id = COALESCE(next_class_id, ?) WHERE id = ? AND school_id = ?`).run(
          nextId,
          currId,
          schoolId
        );
      }
    }

    return { pathwayId: pathway.id, createdCount, classes: insertedOrExisting };
  })();
}

export function ensureCompleteCameroonClassesForSchool(schoolId: number, academicYearId: number): number {
  const presets: PresetKey[] = [
    'ANGLOPHONE_TECHNICAL',
    'ANGLOPHONE_GENERAL',
    'FRANCOPHONE_TECHNICAL',
    'FRANCOPHONE_GENERAL',
  ];
  let totalAdded = 0;
  for (const presetKey of presets) {
    const res = seedEducationPreset({ schoolId, academicYearId, presetKey });
    totalAdded += res.createdCount;
  }
  return totalAdded;
}

export function backfillCompleteClassesForAllSchools(): { schoolsUpdated: number; classesAdded: number } {
  const schools = db.prepare(`SELECT id FROM schools WHERE is_active = 1`).all() as Array<{ id: number }>;
  let schoolsUpdated = 0;
  let classesAdded = 0;

  for (const sc of schools) {
    let yearRow = db
      .prepare(`SELECT id FROM academic_years WHERE school_id = ? ORDER BY is_current DESC, start_date DESC LIMIT 1`)
      .get(sc.id) as { id: number } | undefined;

    if (!yearRow) {
      const yRes = db
        .prepare(
          `INSERT INTO academic_years (school_id, name, start_date, end_date, is_current)
           VALUES (?, '2026-2027', '2026-09-01', '2027-06-30', 1)`
        )
        .run(sc.id);
      yearRow = { id: Number(yRes.lastInsertRowid) };
    }

    const added = ensureCompleteCameroonClassesForSchool(sc.id, yearRow.id);
    if (added > 0) {
      schoolsUpdated += 1;
      classesAdded += added;
    }
  }

  return { schoolsUpdated, classesAdded };
}

export interface FeeStructureRow {
  id: number;
  school_id: number;
  academic_year_id: number;
  class_id: number | null;
  class_ids_json: string;
  education_system: string;
  pathway_type: string;
  trade_id: number | null;
  stream_id: number | null;
  category: string;
  title: string;
  description: string;
  amount: number;
  currency: string;
  due_date: string;
  is_mandatory: number;
  student_category: string;
  effective_start_date: string;
  expiry_date: string;
  is_active: number;
}

export function resolveApplicableFeesForClass(params: {
  schoolId: number;
  academicYearId: number;
  classRow: {
    id: number;
    education_system?: string;
    pathway_type?: string;
    trade_id?: number | null;
    stream_id?: number | null;
  };
  tradeId?: number | null;
  streamId?: number | null;
  studentCategory?: string;
  optionalFeeIds?: number[];
  asOfDate?: string;
}): FeeStructureRow[] {
  const {
    schoolId,
    academicYearId,
    classRow,
    tradeId,
    streamId,
    studentCategory = 'NEW',
    optionalFeeIds = [],
    asOfDate,
  } = params;
  const checkDate = asOfDate || new Date().toISOString().slice(0, 10);
  const effectiveTradeId = tradeId ?? classRow.trade_id ?? null;
  const effectiveStreamId = streamId ?? classRow.stream_id ?? null;

  const candidates = db
    .prepare(
      `SELECT * FROM fee_structures
       WHERE school_id = ? AND academic_year_id = ? AND COALESCE(is_active, 1) = 1`
    )
    .all(schoolId, academicYearId) as FeeStructureRow[];

  return candidates.filter((fee) => {
    // Effective dates
    if (fee.effective_start_date && fee.effective_start_date > checkDate) return false;
    if (fee.expiry_date && fee.expiry_date < checkDate) return false;

    // Student category match
    const feeStuCat = String(fee.student_category || 'ALL').toUpperCase();
    if (feeStuCat !== 'ALL' && feeStuCat !== studentCategory.toUpperCase()) return false;

    // Trade / stream filtering (applies even if combined with class targeting)
    if (fee.trade_id && fee.trade_id !== effectiveTradeId) return false;
    if (fee.stream_id && fee.stream_id !== effectiveStreamId) return false;

    // Class / pathway targeting
    let multiClassIds: number[] = [];
    try {
      const parsed = JSON.parse(fee.class_ids_json || '[]');
      if (Array.isArray(parsed)) multiClassIds = parsed.map(Number).filter((n) => !Number.isNaN(n));
    } catch {
      multiClassIds = [];
    }

    const targetsSpecificClass =
      fee.class_id === classRow.id || multiClassIds.includes(classRow.id);
    const hasExplicitClassScope = Boolean(fee.class_id) || multiClassIds.length > 0;

    if (hasExplicitClassScope) {
      if (!targetsSpecificClass) return false;
    } else {
      // School-wide, trade-wide, stream-wide, or pathway-wide fee
      if (fee.education_system && classRow.education_system && fee.education_system !== classRow.education_system) {
        return false;
      }
      if (fee.pathway_type && classRow.pathway_type && fee.pathway_type !== classRow.pathway_type) {
        return false;
      }
    }

    // Mandatory vs Optional: never auto-bill optional charges unless explicitly selected
    if (fee.is_mandatory === 1) return true;
    return optionalFeeIds.includes(fee.id);
  });
}

export function createStudentFeeSnapshotAndInvoices(params: {
  schoolId: number;
  studentId: number;
  academicYearId: number;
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
  actorUserId: number;
}): { invoiceCount: number; totalBilled: number; snapshotId: number } {
  const {
    schoolId,
    studentId,
    academicYearId,
    classRow,
    tradeId,
    streamId,
    studentCategory = 'NEW',
    optionalFeeIds = [],
    actorUserId,
  } = params;
  const effectiveTradeId = tradeId ?? classRow.trade_id ?? null;
  const effectiveStreamId = streamId ?? classRow.stream_id ?? null;

  const fees = resolveApplicableFeesForClass({
    schoolId,
    academicYearId,
    classRow,
    tradeId: effectiveTradeId,
    streamId: effectiveStreamId,
    studentCategory,
    optionalFeeIds,
  });

  // Snapshot matching installment policy (class-specific first, fallback to school-wide)
  const matchingPolicy =
    db
      .prepare(
        `SELECT * FROM installment_policies
         WHERE school_id = ? AND academic_year_id = ? AND is_active = 1
           AND (class_id = ? OR class_id IS NULL)
         ORDER BY CASE WHEN class_id = ? THEN 0 ELSE 1 END, id DESC LIMIT 1`
      )
      .get(schoolId, academicYearId, classRow.id, classRow.id) || {};

  let runningBalance = 0;
  const billedItems: Array<{
    feeId: number;
    invoiceNumber: string;
    title: string;
    category: string;
    amount: number;
    currency: string;
    dueDate: string;
    isMandatory: boolean;
  }> = [];

  for (const fee of fees) {
    const invNo = `INV-${schoolId}-${studentId}-${fee.id}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    db.prepare(
      `INSERT INTO student_invoices (
        school_id, student_id, academic_year_id, invoice_number, title, category, total_amount, confirmed_paid, status, due_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'UNPAID', ?)`
    ).run(schoolId, studentId, academicYearId, invNo, fee.title, fee.category, fee.amount, fee.due_date);

    const prev = runningBalance;
    runningBalance += fee.amount;
    db.prepare(
      `INSERT INTO financial_ledger (
        school_id, student_id, transaction_id, entry_type, amount, previous_balance, new_balance, reference, description, created_by
      ) VALUES (?, ?, NULL, 'INVOICE_DEBIT', ?, ?, ?, ?, ?, ?)`
    ).run(schoolId, studentId, fee.amount, prev, runningBalance, invNo, fee.title, actorUserId);

    billedItems.push({
      feeId: fee.id,
      invoiceNumber: invNo,
      title: fee.title,
      category: fee.category,
      amount: fee.amount,
      currency: fee.currency,
      dueDate: fee.due_date,
      isMandatory: Boolean(fee.is_mandatory),
    });
  }

  const snapRes = db
    .prepare(
      `INSERT INTO student_fee_snapshots (
        school_id, student_id, academic_year_id, class_id, education_system, pathway_type,
        trade_id, stream_id, student_category, fee_items_json, installment_policy_json, total_billed, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      schoolId,
      studentId,
      academicYearId,
      classRow.id,
      classRow.education_system || '',
      classRow.pathway_type || '',
      effectiveTradeId,
      effectiveStreamId,
      studentCategory,
      JSON.stringify(billedItems),
      JSON.stringify(matchingPolicy),
      runningBalance,
      actorUserId
    );

  return {
    invoiceCount: billedItems.length,
    totalBilled: runningBalance,
    snapshotId: Number(snapRes.lastInsertRowid),
  };
}

export async function generateFeeSchedulePdfBuffer(params: {
  schoolName: string;
  academicYearName: string;
  currency: string;
  scheduleTitle: string;
  rows: Array<{
    className: string;
    system: string;
    pathway: string;
    category: string;
    title: string;
    amount: number;
    dueDate: string;
    mandatory: boolean;
  }>;
}): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 42 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    const width = doc.page.width - 84;
    doc.rect(42, 42, width, 60).fill('#0F2942');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(params.schoolName, 56, 54);
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#E2E8F0')
      .text(`${params.scheduleTitle} · Academic Year: ${params.academicYearName} · Currency: ${params.currency}`, 56, 76);

    let y = 120;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155');
    doc.text('Class / Scope', 42, y);
    doc.text('System / Pathway', 155, y);
    doc.text('Category', 265, y);
    doc.text('Fee Description', 345, y);
    doc.text('Amount', 465, y, { width: 70, align: 'right' });
    y += 14;
    doc.moveTo(42, y).lineTo(42 + width, y).stroke('#CBD5E1');
    y += 8;

    for (const r of params.rows) {
      if (y > doc.page.height - 70) {
        doc.addPage();
        y = 50;
      }
      doc.font('Helvetica').fontSize(8).fillColor('#0F172A');
      doc.text(r.className, 42, y, { width: 108 });
      doc.text(`${r.system || 'All'} / ${r.pathway || 'All'}`, 155, y, { width: 105 });
      doc.text(`${r.category}${r.mandatory ? '' : ' (Opt)'}`, 265, y, { width: 76 });
      doc.text(`${r.title} (Due ${r.dueDate})`, 345, y, { width: 118 });
      doc.font('Helvetica-Bold').text(`${r.amount.toLocaleString('en-US')} ${params.currency}`, 465, y, {
        width: 70,
        align: 'right',
      });
      y += 20;
    }

    doc.end();
  });
}
