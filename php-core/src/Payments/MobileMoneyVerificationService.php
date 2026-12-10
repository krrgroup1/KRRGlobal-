<?php
declare(strict_types=1);

namespace KrrGlobal\Payments;

use PDO;
use RuntimeException;
use Throwable;

final class MobileMoneyVerificationService
{
    public function __construct(private readonly PDO $pdo) {}

    public function submitProof(int $schoolId, int $parentUserId, array $payload, array $uploadedFile): array
    {
        $method = $payload['payment_method'] ?? '';
        if (!in_array($method, ['MTN_MOMO', 'ORANGE_MONEY'], true)) {
            throw new RuntimeException('Only MTN_MOMO and ORANGE_MONEY are supported.');
        }

        $stmt = $this->pdo->prepare(
            'SELECT phone_number FROM school_payment_accounts WHERE school_id = ? AND method = ? AND is_active = 1'
        );
        $stmt->execute([$schoolId, $method]);
        $account = $stmt->fetch();
        if (!$account) {
            throw new RuntimeException('Selected Mobile Money account is not active for this school.');
        }

        // Validate actual MIME type via finfo
        $finfo = new \finfo(FILEINFO_MIME_TYPE);
        $mime = $finfo->file($uploadedFile['tmp_name']);
        $allowedMimes = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'application/pdf' => 'pdf'];
        if (!isset($allowedMimes[$mime])) {
            throw new RuntimeException('Invalid proof file type. Only JPG, PNG, or PDF allowed.');
        }

        $storedName = 'proof_' . bin2hex(random_bytes(16)) . '.' . $allowedMimes[$mime];
        $privateDir = dirname(__DIR__, 2) . '/private_storage/proofs';
        if (!is_dir($privateDir)) {
            mkdir($privateDir, 0750, true);
        }
        if (!move_uploaded_file($uploadedFile['tmp_name'], $privateDir . '/' . $storedName)) {
            throw new RuntimeException('Failed to store proof securely.');
        }

        $submissionRef = 'SUB-' . $schoolId . '-' . strtoupper(bin2hex(random_bytes(4)));

        $this->pdo->beginTransaction();
        try {
            $ins = $this->pdo->prepare(
                'INSERT INTO payment_submissions (
                    school_id, student_id, invoice_id, installment_schedule_id, parent_id,
                    submission_ref, payment_method, amount_submitted, sender_number,
                    receiving_account_number, transaction_ref, transaction_date, status, submitted_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'PENDING_ADMINISTRATOR_VERIFICATION\', ?)'
            );
            $ins->execute([
                $schoolId,
                (int) $payload['student_id'],
                (int) $payload['invoice_id'],
                !empty($payload['installment_schedule_id']) ? (int) $payload['installment_schedule_id'] : null,
                (int) $payload['parent_id'],
                $submissionRef,
                $method,
                (float) $payload['amount_submitted'],
                trim((string) $payload['sender_number']),
                $account['phone_number'],
                trim((string) $payload['transaction_ref']),
                trim((string) $payload['transaction_date']),
                $parentUserId,
            ]);
            $subId = (int) $this->pdo->lastInsertId();

            $this->pdo->prepare(
                'INSERT INTO payment_proofs (school_id, submission_id, original_filename, stored_filename, mime_type, size_bytes)
                 VALUES (?, ?, ?, ?, ?, ?)'
            )->execute([
                $schoolId,
                $subId,
                basename((string) $uploadedFile['name']),
                $storedName,
                $mime,
                (int) $uploadedFile['size'],
            ]);

            $this->pdo->commit();
            return ['submission_id' => $subId, 'submission_ref' => $submissionRef, 'status' => 'PENDING_ADMINISTRATOR_VERIFICATION'];
        } catch (Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    public function confirmPayment(int $schoolId, int $submissionId, int $adminUserId, float $confirmedAmount): array
    {
        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare(
                'SELECT * FROM payment_submissions WHERE id = ? AND school_id = ? FOR UPDATE'
            );
            $stmt->execute([$submissionId, $schoolId]);
            $sub = $stmt->fetch();
            if (!$sub) {
                throw new RuntimeException('Submission not found.');
            }
            if ($sub['status'] === 'CONFIRMED') {
                throw new RuntimeException('Submission already confirmed.');
            }

            $dupStmt = $this->pdo->prepare(
                'SELECT id FROM payment_transactions WHERE school_id = ? AND payment_method = ? AND transaction_ref = ?'
            );
            $dupStmt->execute([$schoolId, $sub['payment_method'], $sub['transaction_ref']]);
            if ($dupStmt->fetch()) {
                throw new RuntimeException('Duplicate Mobile Money transaction reference.');
            }

            $this->pdo->prepare('UPDATE payment_submissions SET status = \'CONFIRMED\' WHERE id = ?')->execute([$submissionId]);
            $this->pdo->prepare(
                'INSERT INTO payment_verifications (school_id, submission_id, action, confirmed_amount, verified_by)
                 VALUES (?, ?, \'CONFIRM\', ?, ?)'
            )->execute([$schoolId, $submissionId, $confirmedAmount, $adminUserId]);

            $this->pdo->prepare(
                'INSERT INTO payment_transactions (school_id, submission_id, student_id, transaction_ref, payment_method, amount_confirmed, confirmed_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $schoolId,
                $submissionId,
                (int) $sub['student_id'],
                $sub['transaction_ref'],
                $sub['payment_method'],
                $confirmedAmount,
                $adminUserId,
            ]);
            $txId = (int) $this->pdo->lastInsertId();

            $this->pdo->prepare(
                'UPDATE student_invoices
                 SET confirmed_paid = confirmed_paid + ?,
                     status = CASE WHEN confirmed_paid + ? >= total_amount THEN \'PAID\' ELSE \'PARTIALLY_PAID\' END
                 WHERE id = ? AND school_id = ?'
            )->execute([$confirmedAmount, $confirmedAmount, (int) $sub['invoice_id'], $schoolId]);

            $receiptNo = 'RCP-' . $schoolId . '-' . date('Y') . '-' . str_pad((string) $txId, 5, '0', STR_PAD_LEFT);
            $verifyCode = 'KRRV-' . strtoupper(bin2hex(random_bytes(6)));

            $this->pdo->prepare(
                'INSERT INTO official_receipts (school_id, transaction_id, student_id, receipt_number, verification_code, qr_payload, amount, currency, amount_in_words, previous_balance, remaining_balance, pdf_stored_filename, issued_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, \'XAF\', ?, 0, 0, ?, ?)'
            )->execute([
                $schoolId,
                $txId,
                (int) $sub['student_id'],
                $receiptNo,
                $verifyCode,
                '/verify-receipt/' . $verifyCode,
                $confirmedAmount,
                (string) $confirmedAmount . ' XAF',
                $receiptNo . '.pdf',
                $adminUserId,
            ]);

            $this->pdo->commit();
            return ['transaction_id' => $txId, 'receipt_number' => $receiptNo, 'verification_code' => $verifyCode];
        } catch (Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }
}
