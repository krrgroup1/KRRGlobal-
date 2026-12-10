import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'crypto';
import fs from 'fs';
import { db, logAudit, SCANNER_DIR } from '../db.ts';
import { resolveSafePrivatePath, validateUploadedFile } from '../security.ts';
import { isGeminiOcrConfigured } from './ocrService.ts';

export interface ScannerConfigRow {
  school_id: number;
  scanner_enabled: number;
  allow_public_qr_verification: number;
  require_verification_code_for_internal: number;
  check_arithmetic_consistency: number;
  detect_visual_tampering: number;
  require_stamp_and_signature: number;
  detect_duplicate_file_hash: number;
  strict_student_name_match: number;
  max_subject_score: number;
  min_passing_average: number;
  average_tolerance: number;
  auto_authentic_threshold: number;
  fraud_flag_threshold: number;
  issuer_declaration: string;
  updated_by: number | null;
  updated_at: string;
}

export interface ScanCheckItem {
  key: string;
  label: string;
  status: 'PASS' | 'WARN' | 'FAIL' | 'SKIPPED';
  detail: string;
}

export interface ExtractedSubjectScore {
  subject: string;
  caScore: number | null;
  practicalScore: number | null;
  examScore: number | null;
  finalScore: number | null;
  coefficient: number | null;
  grade: string;
}

interface VisionForensicExtraction {
  studentName: string;
  schoolName: string;
  academicYear: string;
  term: string;
  classLevel: string;
  registrationNo: string;
  verificationCode: string;
  overallAverage: number | null;
  hasOfficialStamp: boolean | null;
  hasOfficialSignature: boolean | null;
  tamperingSignals: string[];
  subjects: ExtractedSubjectScore[];
  summaryNotes: string;
}

export function getOrInitScannerConfig(schoolId: number): ScannerConfigRow {
  let row = db
    .prepare(`SELECT * FROM report_card_scanner_configs WHERE school_id = ?`)
    .get(schoolId) as ScannerConfigRow | undefined;

  if (!row) {
    db.prepare(`INSERT OR IGNORE INTO report_card_scanner_configs (school_id) VALUES (?)`).run(schoolId);
    row = db
      .prepare(`SELECT * FROM report_card_scanner_configs WHERE school_id = ?`)
      .get(schoolId) as ScannerConfigRow;
  }
  return row;
}

function normalizeName(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function namesMatchLikely(a: string, b: string): boolean {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const ta = new Set(na.split(' ').filter((w) => w.length >= 2));
  const tb = new Set(nb.split(' ').filter((w) => w.length >= 2));
  let overlap = 0;
  for (const w of ta) {
    if (tb.has(w)) overlap += 1;
  }
  const minSize = Math.min(ta.size, tb.size);
  return minSize > 0 && overlap >= Math.max(1, Math.ceil(minSize * 0.6));
}

function extractKrrCodeFromText(text: string): string {
  const m = text.match(/KRR-RC-\d+-\d{4}-[A-F0-9]{6,12}/i);
  return m ? m[0].toUpperCase() : '';
}

async function runGeminiReportCardForensics(
  fileBuffer: Buffer,
  mimeType: string
): Promise<{ ok: boolean; data?: VisionForensicExtraction; error?: string }> {
  if (!isGeminiOcrConfigured()) {
    return {
      ok: false,
      error: 'GEMINI_API_KEY is not configured. Automated visual OCR & tampering inspection was skipped.',
    };
  }

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: fileBuffer.toString('base64'),
            },
          },
          {
            text:
              'Perform a careful academic document verification & forensic inspection on this report card image or PDF. ' +
              'Extract only facts actually visible in the document. Never guess or fabricate missing scores or names. ' +
              'Look specifically for any printed KRR verification code (e.g. KRR-RC-...), school name, student name, registration number, ' +
              'academic year, term, class level, overall average, official school stamp presence, official signature presence, ' +
              'subject scores with coefficients, and ANY signs of visual tampering (mismatched fonts, edited/erased/whited-out scores, ' +
              'misaligned table cells, copy-pasted stamps, inconsistent digits). List any tampering observations in tamperingSignals.',
          },
        ],
      },
      config: {
        systemInstruction:
          'You are a school registrar anti-fraud document auditor. Extract visible facts strictly and honestly report any visual signs of tampering or alteration.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            studentName: { type: Type.STRING },
            schoolName: { type: Type.STRING },
            academicYear: { type: Type.STRING },
            term: { type: Type.STRING },
            classLevel: { type: Type.STRING },
            registrationNo: { type: Type.STRING },
            verificationCode: { type: Type.STRING },
            overallAverage: { type: Type.NUMBER, nullable: true },
            hasOfficialStamp: { type: Type.BOOLEAN, nullable: true },
            hasOfficialSignature: { type: Type.BOOLEAN, nullable: true },
            tamperingSignals: { type: Type.ARRAY, items: { type: Type.STRING } },
            subjects: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  subject: { type: Type.STRING },
                  caScore: { type: Type.NUMBER, nullable: true },
                  practicalScore: { type: Type.NUMBER, nullable: true },
                  examScore: { type: Type.NUMBER, nullable: true },
                  finalScore: { type: Type.NUMBER, nullable: true },
                  coefficient: { type: Type.NUMBER, nullable: true },
                  grade: { type: Type.STRING },
                },
              },
            },
            summaryNotes: { type: Type.STRING },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<VisionForensicExtraction>;
    const normalized: VisionForensicExtraction = {
      studentName: String(parsed.studentName ?? '').trim(),
      schoolName: String(parsed.schoolName ?? '').trim(),
      academicYear: String(parsed.academicYear ?? '').trim(),
      term: String(parsed.term ?? '').trim(),
      classLevel: String(parsed.classLevel ?? '').trim(),
      registrationNo: String(parsed.registrationNo ?? '').trim(),
      verificationCode: String(parsed.verificationCode ?? '').trim().toUpperCase(),
      overallAverage: typeof parsed.overallAverage === 'number' ? parsed.overallAverage : null,
      hasOfficialStamp: typeof parsed.hasOfficialStamp === 'boolean' ? parsed.hasOfficialStamp : null,
      hasOfficialSignature: typeof parsed.hasOfficialSignature === 'boolean' ? parsed.hasOfficialSignature : null,
      tamperingSignals: Array.isArray(parsed.tamperingSignals)
        ? parsed.tamperingSignals.map((x) => String(x).trim()).filter(Boolean)
        : [],
      subjects: Array.isArray(parsed.subjects)
        ? parsed.subjects.map((s) => ({
            subject: String(s.subject ?? '').trim(),
            caScore: typeof s.caScore === 'number' ? s.caScore : null,
            practicalScore: typeof s.practicalScore === 'number' ? s.practicalScore : null,
            examScore: typeof s.examScore === 'number' ? s.examScore : null,
            finalScore: typeof s.finalScore === 'number' ? s.finalScore : null,
            coefficient: typeof s.coefficient === 'number' ? s.coefficient : null,
            grade: String(s.grade ?? '').trim(),
          }))
        : [],
      summaryNotes: String(parsed.summaryNotes ?? '').trim(),
    };
    return { ok: true, data: normalized };
  } catch (err) {
    return {
      ok: false,
      error: `Vision forensic inspection failed: ${(err as Error).message}`,
    };
  }
}

export async function analyzeAndVerifyReportCard(params: {
  schoolId: number;
  actorUserId: number;
  scanSource: 'UPLOAD' | 'CAMERA' | 'QR_CODE' | 'ADMISSION_DOC';
  fileBuffer?: Buffer;
  originalFilename?: string;
  mimeType?: string;
  enteredVerificationCode?: string;
  claimedStudentName?: string;
  claimedAverage?: number | null;
  claimedSubjects?: ExtractedSubjectScore[];
  admissionId?: number | null;
  studentId?: number | null;
  ipAddress?: string;
}): Promise<{
  scanId: number;
  verdict: 'AUTHENTIC' | 'SUSPICIOUS_REVIEW' | 'FRAUD_DETECTED' | 'UNVERIFIED_EXTERNAL';
  trustScore: number;
  checks: ScanCheckItem[];
  fraudFlags: string[];
  matchedRecord: Record<string, unknown> | null;
  extracted: Partial<VisionForensicExtraction>;
  recomputedAverage: number | null;
  aiAnalysisStatus: 'COMPLETED' | 'NOT_CONFIGURED' | 'SKIPPED' | 'ERROR';
  aiAnalysisMessage: string;
}> {
  const config = getOrInitScannerConfig(params.schoolId);
  if (!config.scanner_enabled) {
    throw new Error('Report Card Scanner is currently disabled in this school’s configuration.');
  }

  let storedFilename = '';
  let fileSha256 = '';
  let validatedMime = '';
  let aiAnalysisStatus: 'COMPLETED' | 'NOT_CONFIGURED' | 'SKIPPED' | 'ERROR' = 'SKIPPED';
  let aiAnalysisMessage = 'No file uploaded; performed cryptographic code & registry verification.';
  let extracted: VisionForensicExtraction = {
    studentName: String(params.claimedStudentName ?? '').trim(),
    schoolName: '',
    academicYear: '',
    term: '',
    classLevel: '',
    registrationNo: '',
    verificationCode: '',
    overallAverage: typeof params.claimedAverage === 'number' ? params.claimedAverage : null,
    hasOfficialStamp: null,
    hasOfficialSignature: null,
    tamperingSignals: [],
    subjects: Array.isArray(params.claimedSubjects) ? params.claimedSubjects : [],
    summaryNotes: '',
  };

  if (params.fileBuffer && params.fileBuffer.length > 0) {
    const check = validateUploadedFile(
      params.fileBuffer,
      params.originalFilename || 'report-card.jpg',
      params.mimeType || 'image/jpeg'
    );
    if (!check.valid) {
      throw new Error(check.error || 'Unsupported or invalid report card file.');
    }
    validatedMime = check.detectedMime;
    fileSha256 = crypto.createHash('sha256').update(params.fileBuffer).digest('hex');
    storedFilename = `scan-${params.schoolId}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${check.ext}`;
    const dest = resolveSafePrivatePath(SCANNER_DIR, storedFilename);
    fs.writeFileSync(dest, params.fileBuffer);

    // Quick PDF plain-text token hint if PDF contains embedded code string
    if (check.ext === '.pdf') {
      const rawAscii = params.fileBuffer.toString('latin1');
      const foundCode = extractKrrCodeFromText(rawAscii);
      if (foundCode) extracted.verificationCode = foundCode;
    }

    const aiRes = await runGeminiReportCardForensics(params.fileBuffer, check.detectedMime);
    if (aiRes.ok && aiRes.data) {
      aiAnalysisStatus = 'COMPLETED';
      aiAnalysisMessage = aiRes.data.summaryNotes || 'Visual OCR & anti-tampering analysis completed.';
      extracted = {
        ...aiRes.data,
        studentName: aiRes.data.studentName || extracted.studentName,
        verificationCode: aiRes.data.verificationCode || extracted.verificationCode,
        overallAverage: aiRes.data.overallAverage ?? extracted.overallAverage,
        subjects: aiRes.data.subjects.length > 0 ? aiRes.data.subjects : extracted.subjects,
      };
    } else if (aiRes.error?.includes('GEMINI_API_KEY is not configured')) {
      aiAnalysisStatus = 'NOT_CONFIGURED';
      aiAnalysisMessage = aiRes.error;
    } else {
      aiAnalysisStatus = 'ERROR';
      aiAnalysisMessage = aiRes.error || 'Vision inspection unavailable.';
    }
  }

  // Parse raw QR URL if someone pasted `https://.../verify?verify=KRR-RC-...`
  let rawEnteredCode = String(params.enteredVerificationCode || '').trim();
  const extractedFromUrl = extractKrrCodeFromText(rawEnteredCode);
  if (extractedFromUrl) rawEnteredCode = extractedFromUrl;
  rawEnteredCode = rawEnteredCode.toUpperCase();

  const candidateCode = rawEnteredCode || extractKrrCodeFromText(extracted.verificationCode) || extracted.verificationCode;

  // Lookup official cryptographic record
  let matchedRecord: Record<string, unknown> | null = null;
  if (candidateCode) {
    matchedRecord =
      (db
        .prepare(
          `SELECT rcr.*, st.full_name AS student_name, st.student_reg_no, c.name AS class_name,
                  ay.name AS academic_year_name, sc.name AS school_name
           FROM report_card_records rcr
           JOIN students st ON st.id = rcr.student_id
           JOIN schools sc ON sc.id = rcr.school_id
           LEFT JOIN classes c ON c.id = rcr.class_id
           LEFT JOIN academic_years ay ON ay.id = rcr.academic_year_id
           WHERE rcr.verification_code = ?`
        )
        .get(candidateCode) as Record<string, unknown> | undefined) ?? null;
  }

  // Also match by exact PDF SHA-256 if uploaded file matches an issued PDF bytes
  if (!matchedRecord && fileSha256) {
    matchedRecord =
      (db
        .prepare(
          `SELECT rcr.*, st.full_name AS student_name, st.student_reg_no, c.name AS class_name,
                  ay.name AS academic_year_name, sc.name AS school_name
           FROM report_card_records rcr
           JOIN students st ON st.id = rcr.student_id
           JOIN schools sc ON sc.id = rcr.school_id
           LEFT JOIN classes c ON c.id = rcr.class_id
           LEFT JOIN academic_years ay ON ay.id = rcr.academic_year_id
           WHERE rcr.document_sha256 = ? AND rcr.document_sha256 != ''`
        )
        .get(fileSha256) as Record<string, unknown> | undefined) ?? null;
  }

  const checks: ScanCheckItem[] = [];
  const fraudFlags: string[] = [];
  let trustScore = matchedRecord ? 92 : 65;

  // 1. Cryptographic Registry / Verification Code Check
  if (matchedRecord) {
    if (String(matchedRecord.status) === 'REVOKED') {
      fraudFlags.push('CODE_REVOKED');
      trustScore -= 65;
      checks.push({
        key: 'registry',
        label: 'Official KRR Registry Match',
        status: 'FAIL',
        detail: `Verification code ${matchedRecord.verification_code} was REVOKED (${matchedRecord.revoked_reason || 'Administrative revocation'}).`,
      });
    } else {
      checks.push({
        key: 'registry',
        label: 'Official KRR Registry Match',
        status: 'PASS',
        detail: `Matched valid issued record ${matchedRecord.verification_code} for ${matchedRecord.student_name} (${matchedRecord.term} · Avg ${Number(matchedRecord.weighted_average).toFixed(2)}/20).`,
      });

      // Compare extracted student name / average against authoritative snapshot if extracted
      if (extracted.studentName && !namesMatchLikely(extracted.studentName, String(matchedRecord.student_name))) {
        fraudFlags.push('STUDENT_IDENTITY_MISMATCH');
        trustScore -= 45;
        checks.push({
          key: 'record_identity',
          label: 'Registry Student Identity Match',
          status: 'FAIL',
          detail: `Document student "${extracted.studentName}" does not match official holder "${matchedRecord.student_name}".`,
        });
      }
      if (
        extracted.overallAverage !== null &&
        Math.abs(extracted.overallAverage - Number(matchedRecord.weighted_average)) > Number(config.average_tolerance)
      ) {
        fraudFlags.push('OFFICIAL_RECORD_AVERAGE_MISMATCH');
        trustScore -= 50;
        checks.push({
          key: 'record_average',
          label: 'Registry Average Integrity',
          status: 'FAIL',
          detail: `Document shows average ${extracted.overallAverage.toFixed(2)} but official ledger recorded ${Number(matchedRecord.weighted_average).toFixed(2)}.`,
        });
      }
    }
  } else if (candidateCode) {
    fraudFlags.push('INVALID_VERIFICATION_CODE');
    trustScore -= 55;
    checks.push({
      key: 'registry',
      label: 'Official KRR Registry Match',
      status: 'FAIL',
      detail: `Verification code "${candidateCode}" does not exist in the official KRR ledger.`,
    });
  } else {
    const school = db.prepare(`SELECT name FROM schools WHERE id = ?`).get(params.schoolId) as { name: string };
    const claimsCurrentSchool =
      extracted.schoolName && namesMatchLikely(extracted.schoolName, school.name);
    if (claimsCurrentSchool && config.require_verification_code_for_internal) {
      fraudFlags.push('MISSING_INTERNAL_VERIFICATION_CODE');
      trustScore -= 30;
      checks.push({
        key: 'registry',
        label: 'Internal School QR / Code Requirement',
        status: 'FAIL',
        detail: `Document names "${extracted.schoolName}" without a valid KRR-RC verification code.`,
      });
    } else {
      checks.push({
        key: 'registry',
        label: 'External Transcript / Registry Check',
        status: 'WARN',
        detail: 'No KRR verification code present — treated as an external/previous-school document.',
      });
    }
  }

  // 2. Arithmetic Consistency & Subject Score Bounds
  let recomputedAverage: number | null = null;
  if (config.check_arithmetic_consistency && extracted.subjects.length > 0) {
    let weightedSum = 0;
    let coefSum = 0;
    const outOfRangeSubjects: string[] = [];

    for (const s of extracted.subjects) {
      const score = s.finalScore;
      if (score !== null) {
        if (score < 0 || score > Number(config.max_subject_score)) {
          outOfRangeSubjects.push(`${s.subject} (${score}/${config.max_subject_score})`);
        }
        const coef = s.coefficient && s.coefficient > 0 ? s.coefficient : 1;
        weightedSum += score * coef;
        coefSum += coef;
      }
    }

    if (outOfRangeSubjects.length > 0) {
      fraudFlags.push('SCORE_OUT_OF_RANGE');
      trustScore -= 35;
      checks.push({
        key: 'score_range',
        label: 'Subject Score Range Audit',
        status: 'FAIL',
        detail: `Scores exceed configured ceiling (${config.max_subject_score}): ${outOfRangeSubjects.join(', ')}.`,
      });
    } else {
      checks.push({
        key: 'score_range',
        label: 'Subject Score Range Audit',
        status: 'PASS',
        detail: `All ${extracted.subjects.length} extracted subject scores fall within 0–${config.max_subject_score}.`,
      });
    }

    if (coefSum > 0) {
      recomputedAverage = Number((weightedSum / coefSum).toFixed(2));
      if (extracted.overallAverage !== null) {
        const diff = Math.abs(recomputedAverage - extracted.overallAverage);
        if (diff > Number(config.average_tolerance)) {
          fraudFlags.push('ARITHMETIC_MISMATCH');
          trustScore -= 35;
          checks.push({
            key: 'arithmetic',
            label: 'Weighted Average Arithmetic Check',
            status: 'FAIL',
            detail: `Recomputed subject average is ${recomputedAverage.toFixed(2)}, differing by ${diff.toFixed(2)} from claimed ${extracted.overallAverage.toFixed(2)} (tolerance ±${config.average_tolerance}).`,
          });
        } else {
          checks.push({
            key: 'arithmetic',
            label: 'Weighted Average Arithmetic Check',
            status: 'PASS',
            detail: `Recomputed average ${recomputedAverage.toFixed(2)} matches claimed ${extracted.overallAverage.toFixed(2)} within ±${config.average_tolerance}.`,
          });
        }
      }
    }
  } else if (config.check_arithmetic_consistency) {
    checks.push({
      key: 'arithmetic',
      label: 'Weighted Average Arithmetic Check',
      status: 'SKIPPED',
      detail: 'No subject grade table extracted for arithmetic recomputation.',
    });
  }

  // 3. Visual Tampering Forensics
  if (config.detect_visual_tampering && aiAnalysisStatus === 'COMPLETED') {
    if (extracted.tamperingSignals.length > 0) {
      fraudFlags.push('VISUAL_TAMPERING_SUSPECTED');
      trustScore -= 35;
      checks.push({
        key: 'tampering',
        label: 'Visual Tampering Forensics',
        status: 'FAIL',
        detail: extracted.tamperingSignals.join(' | '),
      });
    } else {
      checks.push({
        key: 'tampering',
        label: 'Visual Tampering Forensics',
        status: 'PASS',
        detail: 'No obvious font, alignment, erasure, or digit manipulation detected.',
      });
    }
  }

  // 4. Stamp & Signature Presence
  if (config.require_stamp_and_signature && aiAnalysisStatus === 'COMPLETED') {
    const missingStamp = extracted.hasOfficialStamp === false;
    const missingSig = extracted.hasOfficialSignature === false;
    if (missingStamp || missingSig) {
      fraudFlags.push('MISSING_STAMP_OR_SIGNATURE');
      trustScore -= 20;
      checks.push({
        key: 'stamp_signature',
        label: 'Official Stamp & Signature Check',
        status: 'WARN',
        detail: [
          missingStamp ? 'School stamp not clearly detected' : '',
          missingSig ? 'Principal/authorized signature not clearly detected' : '',
        ]
          .filter(Boolean)
          .join('; '),
      });
    } else if (extracted.hasOfficialStamp && extracted.hasOfficialSignature) {
      checks.push({
        key: 'stamp_signature',
        label: 'Official Stamp & Signature Check',
        status: 'PASS',
        detail: 'Official stamp and authorized signature visually detected.',
      });
    }
  }

  // 5. Duplicate File Hash across Different Admissions/Students
  if (config.detect_duplicate_file_hash && fileSha256) {
    const prevScan = db
      .prepare(
        `SELECT id, extracted_student_name, admission_id, student_id, created_at
         FROM report_card_scans
         WHERE school_id = ? AND file_sha256 = ?
           AND (COALESCE(admission_id, 0) != COALESCE(?, 0) OR COALESCE(student_id, 0) != COALESCE(?, 0))
         LIMIT 1`
      )
      .get(params.schoolId, fileSha256, params.admissionId ?? null, params.studentId ?? null) as
      | { id: number; extracted_student_name: string; created_at: string }
      | undefined;

    if (prevScan) {
      fraudFlags.push('DUPLICATE_DOCUMENT_REUSE');
      trustScore -= 30;
      checks.push({
        key: 'duplicate_hash',
        label: 'Duplicate File Hash Audit',
        status: 'FAIL',
        detail: `Identical file SHA-256 was previously scanned in scan #${prevScan.id} (${prevScan.extracted_student_name || 'another applicant'}).`,
      });
    } else {
      checks.push({
        key: 'duplicate_hash',
        label: 'Duplicate File Hash Audit',
        status: 'PASS',
        detail: 'Unique file digest — not reused across multiple applicants.',
      });
    }
  }

  // 6. Strict Student Name Match against Linked Admission / Student Record
  if (config.strict_student_name_match && (params.admissionId || params.studentId) && extracted.studentName) {
    let expectedName = '';
    if (params.studentId) {
      const st = db.prepare(`SELECT full_name FROM students WHERE id = ? AND school_id = ?`).get(params.studentId, params.schoolId) as
        | { full_name: string }
        | undefined;
      expectedName = st?.full_name || '';
    } else if (params.admissionId) {
      const adm = db.prepare(`SELECT student_full_name FROM admissions WHERE id = ? AND school_id = ?`).get(params.admissionId, params.schoolId) as
        | { student_full_name: string }
        | undefined;
      expectedName = adm?.student_full_name || '';
    }

    if (expectedName) {
      if (namesMatchLikely(extracted.studentName, expectedName)) {
        checks.push({
          key: 'applicant_match',
          label: 'Applicant / Student Name Match',
          status: 'PASS',
          detail: `Document holder "${extracted.studentName}" matches linked record "${expectedName}".`,
        });
      } else {
        fraudFlags.push('APPLICANT_NAME_MISMATCH');
        trustScore -= 35;
        checks.push({
          key: 'applicant_match',
          label: 'Applicant / Student Name Match',
          status: 'FAIL',
          detail: `Document holder "${extracted.studentName}" differs from linked record "${expectedName}".`,
        });
      }
    }
  }

  trustScore = Math.max(0, Math.min(100, Math.round(trustScore)));

  let verdict: 'AUTHENTIC' | 'SUSPICIOUS_REVIEW' | 'FRAUD_DETECTED' | 'UNVERIFIED_EXTERNAL';
  const hasSevereCodeFraud =
    fraudFlags.includes('CODE_REVOKED') ||
    fraudFlags.includes('INVALID_VERIFICATION_CODE') ||
    fraudFlags.includes('OFFICIAL_RECORD_AVERAGE_MISMATCH') ||
    fraudFlags.includes('STUDENT_IDENTITY_MISMATCH');

  if (hasSevereCodeFraud || trustScore < Number(config.fraud_flag_threshold)) {
    verdict = 'FRAUD_DETECTED';
  } else if (matchedRecord && trustScore >= Number(config.auto_authentic_threshold) && fraudFlags.length === 0) {
    verdict = 'AUTHENTIC';
  } else if (fraudFlags.length > 0 || trustScore < Number(config.auto_authentic_threshold)) {
    verdict = 'SUSPICIOUS_REVIEW';
  } else {
    verdict = 'UNVERIFIED_EXTERNAL';
  }

  const ins = db
    .prepare(
      `INSERT INTO report_card_scans (
        school_id, scanned_by_user_id, admission_id, student_id, matched_record_id, scan_source,
        original_filename, stored_filename, file_sha256, entered_verification_code,
        extracted_verification_code, extracted_student_name, extracted_school_name,
        extracted_academic_year, extracted_term, extracted_class_level, claimed_average,
        recomputed_average, extracted_subjects_json, checks_json, fraud_flags_json,
        trust_score, verdict, review_status, review_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
    )
    .run(
      params.schoolId,
      params.actorUserId,
      params.admissionId ?? null,
      params.studentId ?? null,
      matchedRecord ? Number(matchedRecord.id) : null,
      params.scanSource,
      params.originalFilename || '',
      storedFilename,
      fileSha256,
      rawEnteredCode,
      extracted.verificationCode,
      extracted.studentName,
      extracted.schoolName,
      extracted.academicYear,
      extracted.term,
      extracted.classLevel,
      extracted.overallAverage,
      recomputedAverage,
      JSON.stringify(extracted.subjects),
      JSON.stringify(checks),
      JSON.stringify(fraudFlags),
      trustScore,
      verdict,
      aiAnalysisMessage
    );

  const scanId = Number(ins.lastInsertRowid);
  logAudit({
    schoolId: params.schoolId,
    actorUserId: params.actorUserId,
    entityType: 'report_card_scan',
    entityId: scanId,
    action: `REPORT_CARD_SCANNED_${verdict}`,
    details: {
      scanSource: params.scanSource,
      trustScore,
      fraudFlags,
      matchedCode: matchedRecord?.verification_code || null,
      mime: validatedMime || null,
    },
    ipAddress: params.ipAddress,
  });

  return {
    scanId,
    verdict,
    trustScore,
    checks,
    fraudFlags,
    matchedRecord,
    extracted,
    recomputedAverage,
    aiAnalysisStatus,
    aiAnalysisMessage,
  };
}
