<?php
declare(strict_types=1);

namespace KrrGlobalWp;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Academic configuration, Anglophone/Francophone/Technical structures,
 * online admissions, teacher marks workflow, report cards, and attendance.
 */
final class AcademicsService
{
    public static function submit_admission(int $schoolId, array $payload, ?array $docFile = null): array
    {
        global $wpdb;
        $studentName = sanitize_text_field((string) ($payload['student_name'] ?? ''));
        $parentName = sanitize_text_field((string) ($payload['parent_name'] ?? ''));
        $parentEmail = sanitize_email((string) ($payload['parent_email'] ?? ''));
        $parentPhone = sanitize_text_field((string) ($payload['parent_phone'] ?? ''));
        $dob = sanitize_text_field((string) ($payload['dob'] ?? ''));

        if ($studentName === '' || $parentName === '' || $parentEmail === '' || $parentPhone === '') {
            throw new \RuntimeException('Student name and parent/guardian name, email, and phone are required.');
        }

        // Duplicate prevention per school
        $dup = (int) $wpdb->get_var(
            $wpdb->prepare(
                "SELECT id FROM {$wpdb->prefix}krr_admissions WHERE school_id = %d AND LOWER(student_name) = %s AND LOWER(parent_email) = %s AND status IN ('PENDING_REVIEW','APPROVED')",
                $schoolId,
                strtolower($studentName),
                strtolower($parentEmail)
            )
        );
        if ($dup > 0) {
            throw new \RuntimeException('An admission application for this student and parent email already exists.');
        }

        $docPath = '';
        if ($docFile && !empty($docFile['tmp_name'])) {
            $saved = Security::store_private_upload($docFile, 'documents');
            $docPath = $saved['stored_filename'];
        }

        $appRef = 'ADM-' . $schoolId . '-' . strtoupper(bin2hex(random_bytes(4)));
        $wpdb->insert($wpdb->prefix . 'krr_admissions', [
            'school_id' => $schoolId,
            'application_ref' => $appRef,
            'student_name' => $studentName,
            'dob' => $dob !== '' ? $dob : null,
            'gender' => sanitize_text_field((string) ($payload['gender'] ?? '')),
            'previous_school' => sanitize_text_field((string) ($payload['previous_school'] ?? '')),
            'education_system' => sanitize_text_field((string) ($payload['education_system'] ?? 'ANGLOPHONE')),
            'pathway_type' => sanitize_text_field((string) ($payload['pathway_type'] ?? 'GENERAL')),
            'class_id' => absint($payload['class_id'] ?? 0),
            'trade_or_stream' => sanitize_text_field((string) ($payload['trade_or_stream'] ?? '')),
            'parent_name' => $parentName,
            'parent_email' => $parentEmail,
            'parent_phone' => $parentPhone,
            'document_path' => $docPath,
            'status' => 'PENDING_REVIEW',
        ]);
        $admId = (int) $wpdb->insert_id;

        Security::log_audit($schoolId, null, 'admission', (string) $admId, 'ADMISSION_SUBMITTED', ['app_ref' => $appRef]);
        return ['admission_id' => $admId, 'application_ref' => $appRef, 'status' => 'PENDING_REVIEW'];
    }

    public static function approve_admission(int $schoolId, int $admissionId, int $reviewerId): array
    {
        global $wpdb;
        $wpdb->query('START TRANSACTION');
        try {
            $adm = $wpdb->get_row(
                $wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_admissions WHERE id = %d AND school_id = %d FOR UPDATE", $admissionId, $schoolId),
                ARRAY_A
            );
            if (!$adm) {
                throw new \RuntimeException('Admission record not found.');
            }
            if ($adm['status'] === 'APPROVED') {
                throw new \RuntimeException('Admission already approved.');
            }

            // Find or create parent record
            $parentId = (int) $wpdb->get_var(
                $wpdb->prepare("SELECT id FROM {$wpdb->prefix}krr_parents WHERE school_id = %d AND LOWER(email) = %s LIMIT 1", $schoolId, strtolower((string) $adm['parent_email']))
            );
            if ($parentId === 0) {
                $wpdb->insert($wpdb->prefix . 'krr_parents', [
                    'school_id' => $schoolId,
                    'full_name' => (string) $adm['parent_name'],
                    'email' => (string) $adm['parent_email'],
                    'phone' => (string) $adm['parent_phone'],
                    'whatsapp_number' => (string) $adm['parent_phone'],
                ]);
                $parentId = (int) $wpdb->insert_id;
            }

            $seq = ((int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM {$wpdb->prefix}krr_students WHERE school_id = %d", $schoolId))) + 1;
            $regNo = 'STD-' . $schoolId . '-' . gmdate('Y') . '-' . str_pad((string) $seq, 4, '0', STR_PAD_LEFT);

            $wpdb->insert($wpdb->prefix . 'krr_students', [
                'school_id' => $schoolId,
                'parent_id' => $parentId,
                'admission_id' => $admissionId,
                'student_reg_no' => $regNo,
                'full_name' => (string) $adm['student_name'],
                'dob' => $adm['dob'],
                'gender' => (string) $adm['gender'],
                'class_id' => (int) $adm['class_id'],
                'education_system' => (string) $adm['education_system'],
                'pathway_type' => (string) $adm['pathway_type'],
                'trade_or_stream' => (string) $adm['trade_or_stream'],
                'status' => 'ACTIVE',
            ]);
            $studentId = (int) $wpdb->insert_id;

            // Create invoices from class fee structures if defined
            $fees = $wpdb->get_results(
                $wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_fee_structures WHERE school_id = %d AND (class_id = %d OR class_id = 0)", $schoolId, (int) $adm['class_id']),
                ARRAY_A
            ) ?: [];
            foreach ($fees as $fee) {
                $invNo = 'INV-' . $schoolId . '-' . $studentId . '-' . (int) $fee['id'];
                $wpdb->insert($wpdb->prefix . 'krr_student_invoices', [
                    'school_id' => $schoolId,
                    'student_id' => $studentId,
                    'fee_structure_id' => (int) $fee['id'],
                    'invoice_number' => $invNo,
                    'title' => (string) $fee['title'],
                    'total_amount' => (float) $fee['amount'],
                    'confirmed_paid' => 0,
                    'currency' => (string) $fee['currency'],
                    'due_date' => $fee['due_date'],
                    'status' => 'UNPAID',
                ]);
            }

            $wpdb->update($wpdb->prefix . 'krr_admissions', [
                'status' => 'APPROVED',
                'reviewed_by' => $reviewerId,
                'reviewed_at' => current_time('mysql', true),
            ], ['id' => $admissionId]);

            $wpdb->query('COMMIT');
            Security::log_audit($schoolId, $reviewerId, 'student', (string) $studentId, 'ADMISSION_APPROVED_STUDENT_ENROLLED', ['reg_no' => $regNo]);
            return ['student_id' => $studentId, 'student_reg_no' => $regNo];
        } catch (\Throwable $e) {
            $wpdb->query('ROLLBACK');
            throw $e;
        }
    }

    public static function save_teacher_marks(int $schoolId, int $teacherWpUserId, string $term, int $studentId, int $classId, int $subjectId, float $ca, float $practical, float $exam, string $remark, bool $submitFinal = false): array
    {
        global $wpdb;
        $table = $wpdb->prefix . 'krr_assessments';
        $existing = $wpdb->get_row(
            $wpdb->prepare("SELECT * FROM {$table} WHERE school_id = %d AND term = %s AND student_id = %d AND subject_id = %d", $schoolId, $term, $studentId, $subjectId),
            ARRAY_A
        );

        if ($existing && in_array($existing['status'], ['APPROVED', 'PUBLISHED'], true) && !current_user_can('krr_manage_school')) {
            throw new \RuntimeException('Published or approved marks cannot be altered by teacher without School Admin authorization.');
        }

        $subj = $wpdb->get_row(
            $wpdb->prepare("SELECT coefficient FROM {$wpdb->prefix}krr_subjects WHERE id = %d AND school_id = %d", $subjectId, $schoolId),
            ARRAY_A
        );
        $coeff = $subj ? (float) $subj['coefficient'] : 1.0;
        $total = round($ca + $practical + $exam, 2);
        $status = $submitFinal ? 'SUBMITTED' : 'DRAFT';

        $data = [
            'school_id' => $schoolId,
            'term' => sanitize_text_field($term),
            'student_id' => $studentId,
            'class_id' => $classId,
            'subject_id' => $subjectId,
            'ca_score' => $ca,
            'practical_score' => $practical,
            'exam_score' => $exam,
            'total_score' => $total,
            'coefficient' => $coeff,
            'teacher_remark' => sanitize_text_field($remark),
            'status' => $status,
            'teacher_wp_user_id' => $teacherWpUserId,
            'updated_at' => current_time('mysql', true),
        ];

        if ($existing) {
            $wpdb->update($table, $data, ['id' => (int) $existing['id']]);
            $id = (int) $existing['id'];
        } else {
            $wpdb->insert($table, $data);
            $id = (int) $wpdb->insert_id;
        }

        Security::log_audit($schoolId, $teacherWpUserId, 'assessment', (string) $id, 'MARKS_' . $status, ['student_id' => $studentId, 'total' => $total]);
        return ['id' => $id, 'total_score' => $total, 'status' => $status];
    }

    public static function publish_student_report_card(int $schoolId, int $studentId, string $term, int $publisherId): array
    {
        global $wpdb;
        $rows = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT a.*, sub.name_en AS subject_name, sub.code AS subject_code
                 FROM {$wpdb->prefix}krr_assessments a
                 JOIN {$wpdb->prefix}krr_subjects sub ON sub.id = a.subject_id
                 WHERE a.school_id = %d AND a.student_id = %d AND a.term = %s",
                $schoolId,
                $studentId,
                $term
            ),
            ARRAY_A
        ) ?: [];

        if (empty($rows)) {
            throw new \RuntimeException('No assessment marks found for this student and term.');
        }

        $weightedSum = 0.0;
        $totalCoeff = 0.0;
        foreach ($rows as $r) {
            $weightedSum += ((float) $r['total_score']) * ((float) $r['coefficient']);
            $totalCoeff += (float) $r['coefficient'];
        }
        $avg = $totalCoeff > 0 ? round($weightedSum / $totalCoeff, 2) : 0.0;
        $code = 'KRR-RC-' . $schoolId . '-' . strtoupper(bin2hex(random_bytes(5)));
        $snapshot = wp_json_encode($rows);
        $hash = hash('sha256', (string) $snapshot);

        $wpdb->query(
            $wpdb->prepare(
                "UPDATE {$wpdb->prefix}krr_assessments SET status = 'PUBLISHED', approved_by = %d WHERE school_id = %d AND student_id = %d AND term = %s",
                $publisherId,
                $schoolId,
                $studentId,
                $term
            )
        );

        $wpdb->insert($wpdb->prefix . 'krr_report_cards', [
            'school_id' => $schoolId,
            'student_id' => $studentId,
            'class_id' => (int) $rows[0]['class_id'],
            'term' => $term,
            'verification_code' => $code,
            'weighted_average' => $avg,
            'total_coefficient' => $totalCoeff,
            'subject_count' => count($rows),
            'snapshot_json' => $snapshot,
            'snapshot_hash' => $hash,
            'status' => 'VALID',
            'published_by' => $publisherId,
        ]);

        $rcId = (int) $wpdb->insert_id;
        Security::log_audit($schoolId, $publisherId, 'report_card', (string) $rcId, 'REPORT_CARD_PUBLISHED', ['code' => $code, 'average' => $avg]);
        return ['report_card_id' => $rcId, 'verification_code' => $code, 'weighted_average' => $avg];
    }

    public static function record_attendance(int $schoolId, int $studentId, int $classId, string $date, string $status, string $note, int $actorId): array
    {
        $cleanStatus = strtoupper(sanitize_text_field($status));
        if (!in_array($cleanStatus, ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'], true)) {
            throw new \InvalidArgumentException('Attendance status must be PRESENT, ABSENT, LATE, or EXCUSED.');
        }
        $cleanDate = sanitize_text_field($date ?: gmdate('Y-m-d'));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $cleanDate)) {
            throw new \InvalidArgumentException('Attendance date must be formatted YYYY-MM-DD.');
        }

        global $wpdb;
        $student = $wpdb->get_row(
            $wpdb->prepare("SELECT id, class_id FROM {$wpdb->prefix}krr_students WHERE id = %d AND school_id = %d", $studentId, $schoolId),
            ARRAY_A
        );
        if (!$student) {
            throw new \RuntimeException('Student does not belong to this school.');
        }

        $effectiveClassId = $classId > 0 ? $classId : (int) $student['class_id'];
        $table = $wpdb->prefix . 'krr_attendance';
        $existingId = (int) $wpdb->get_var(
            $wpdb->prepare("SELECT id FROM {$table} WHERE school_id = %d AND student_id = %d AND attendance_date = %s", $schoolId, $studentId, $cleanDate)
        );

        $data = [
            'school_id' => $schoolId,
            'student_id' => $studentId,
            'class_id' => $effectiveClassId,
            'attendance_date' => $cleanDate,
            'status' => $cleanStatus,
            'note' => sanitize_text_field($note),
            'recorded_by' => $actorId,
        ];

        if ($existingId > 0) {
            $wpdb->update($table, $data, ['id' => $existingId]);
            $id = $existingId;
        } else {
            $wpdb->insert($table, $data);
            $id = (int) $wpdb->insert_id;
        }

        Security::log_audit($schoolId, $actorId, 'attendance', (string) $id, 'ATTENDANCE_RECORDED', ['student_id' => $studentId, 'status' => $cleanStatus, 'date' => $cleanDate]);
        return ['id' => $id, 'status' => $cleanStatus, 'attendance_date' => $cleanDate];
    }
}
