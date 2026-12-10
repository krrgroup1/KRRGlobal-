import { GoogleGenAI, Type } from '@google/genai';
import fs from 'fs';
import { db, DOCUMENTS_DIR } from '../db.ts';
import { resolveSafePrivatePath } from '../security.ts';

export interface OcrSubjectItem {
  subject: string;
  gradeOrScore: string;
  coefficient?: number | null;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface OcrExtractionOutput {
  studentName: string;
  academicYear: string;
  classLevel: string;
  overallAverage: number | null;
  subjects: OcrSubjectItem[];
  uncertainFlags: string[];
  notes: string;
}

export function isGeminiOcrConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export async function runReportCardOcr(params: {
  documentId: number;
  schoolId: number;
  admissionId?: number | null;
  studentId?: number | null;
  minPromotionAverage?: number;
}): Promise<{
  ok: boolean;
  status: 'EXTRACTED' | 'NOT_CONFIGURED' | 'ERROR';
  extractionId?: number;
  data?: OcrExtractionOutput;
  error?: string;
}> {
  if (!isGeminiOcrConfigured()) {
    return {
      ok: false,
      status: 'NOT_CONFIGURED',
      error: 'GEMINI_API_KEY is not configured. Configure it in server secrets or enter academic data manually for administrator review.',
    };
  }

  const doc = db
    .prepare(`SELECT * FROM documents WHERE id = ? AND school_id = ?`)
    .get(params.documentId, params.schoolId) as
    | {
        id: number;
        stored_filename: string;
        mime_type: string;
        original_filename: string;
      }
    | undefined;

  if (!doc) {
    return { ok: false, status: 'ERROR', error: 'Document not found for this school.' };
  }

  let filePath: string;
  try {
    filePath = resolveSafePrivatePath(DOCUMENTS_DIR, doc.stored_filename);
  } catch (err) {
    return { ok: false, status: 'ERROR', error: (err as Error).message };
  }

  if (!fs.existsSync(filePath)) {
    return { ok: false, status: 'ERROR', error: 'Stored document file is missing on disk.' };
  }

  const fileBytes = fs.readFileSync(filePath);
  const base64Data = fileBytes.toString('base64');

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
              mimeType: doc.mime_type,
              data: base64Data,
            },
          },
          {
            text:
              'Analyze this academic report card or transcript carefully. Extract ONLY clearly visible facts. ' +
              'Never invent, guess, or fabricate student names, academic years, classes, subjects, or grades. ' +
              'If any field is blurry, cut off, handwritten ambiguously, or missing, leave it empty/null and describe it in uncertainFlags so a human admissions officer can review it.',
          },
        ],
      },
      config: {
        systemInstruction:
          'You are an academic document OCR assistant for school admissions. Accuracy and honesty are critical. Never fabricate missing grades.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            studentName: { type: Type.STRING },
            academicYear: { type: Type.STRING },
            classLevel: { type: Type.STRING },
            overallAverage: { type: Type.NUMBER, nullable: true },
            subjects: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  subject: { type: Type.STRING },
                  gradeOrScore: { type: Type.STRING },
                  coefficient: { type: Type.NUMBER, nullable: true },
                  confidence: { type: Type.STRING },
                },
              },
            },
            uncertainFlags: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            notes: { type: Type.STRING },
          },
        },
      },
    });

    const rawText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(rawText) as Partial<OcrExtractionOutput>;

    const normalized: OcrExtractionOutput = {
      studentName: String(parsed.studentName ?? ''),
      academicYear: String(parsed.academicYear ?? ''),
      classLevel: String(parsed.classLevel ?? ''),
      overallAverage: typeof parsed.overallAverage === 'number' ? parsed.overallAverage : null,
      subjects: Array.isArray(parsed.subjects)
        ? parsed.subjects.map((s) => ({
            subject: String(s.subject ?? ''),
            gradeOrScore: String(s.gradeOrScore ?? ''),
            coefficient: typeof s.coefficient === 'number' ? s.coefficient : null,
            confidence:
              s.confidence === 'HIGH' || s.confidence === 'MEDIUM' || s.confidence === 'LOW'
                ? s.confidence
                : 'MEDIUM',
          }))
        : [],
      uncertainFlags: Array.isArray(parsed.uncertainFlags)
        ? parsed.uncertainFlags.map((f) => String(f))
        : [],
      notes: String(parsed.notes ?? ''),
    };

    const minAvg = params.minPromotionAverage ?? 10.0;
    const promotionEligible =
      normalized.overallAverage !== null ? (normalized.overallAverage >= minAvg ? 1 : 0) : null;

    let comparisonNotes = normalized.notes;
    if (normalized.overallAverage !== null) {
      comparisonNotes =
        `Extracted average ${normalized.overallAverage} compared against school promotion threshold ${minAvg}. ` +
        comparisonNotes;
    } else {
      normalized.uncertainFlags.push('Overall average could not be clearly determined from document.');
    }

    const insert = db
      .prepare(
        `INSERT INTO ocr_extractions (
          school_id, document_id, admission_id, student_id, provider, raw_json,
          extracted_student_name, extracted_academic_year, extracted_class,
          extracted_average, extracted_subjects_json, uncertain_flags_json,
          promotion_eligible, comparison_notes, verification_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_REVIEW')`
      )
      .run(
        params.schoolId,
        params.documentId,
        params.admissionId ?? null,
        params.studentId ?? null,
        'gemini-4-hydrogen',
        rawText,
        normalized.studentName,
        normalized.academicYear,
        normalized.classLevel,
        normalized.overallAverage,
        JSON.stringify(normalized.subjects),
        JSON.stringify(normalized.uncertainFlags),
        promotionEligible,
        comparisonNotes.trim()
      );

    return {
      ok: true,
      status: 'EXTRACTED',
      extractionId: Number(insert.lastInsertRowid),
      data: normalized,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'ERROR',
      error: `OCR extraction failed: ${(err as Error).message}`,
    };
  }
}
