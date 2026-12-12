<?php
declare(strict_types=1);

namespace KrrGlobalWp;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Server-side MTN Mobile Money & Orange Money manual verification,
 * immutable financial ledger, traceable refunds, and official receipt generation.
 */
final class FinanceService
{
    public static function configure_payment_account(int $schoolId, string $method, string $accountName, string $phoneNumber, string $instructions, int $actorId): void
    {
        if (!in_array($method, ['MTN_MOMO', 'ORANGE_MONEY'], true)) {
            throw new \InvalidArgumentException('Only MTN_MOMO and ORANGE_MONEY payment accounts are permitted.');
        }

        global $wpdb;
        $table = $wpdb->prefix . 'krr_school_payment_accounts';
        $existingId = (int) $wpdb->get_var(
            $wpdb->prepare("SELECT id FROM {$table} WHERE school_id = %d AND method = %s", $schoolId, $method)
        );

        $data = [
            'school_id' => $schoolId,
            'method' => $method,
            'account_name' => sanitize_text_field($accountName),
            'phone_number' => sanitize_text_field($phoneNumber),
            'instructions' => sanitize_textarea_field($instructions),
            'is_active' => 1,
        ];

        if ($existingId > 0) {
            $wpdb->update($table, $data, ['id' => $existingId]);
        } else {
            $wpdb->insert($table, $data);
        }

        Security::log_audit($schoolId, $actorId, 'payment_account', $method, 'PAYMENT_ACCOUNT_SAVED', ['phone' => $phoneNumber]);
    }

    public static function submit_payment_proof(int $schoolId, int $parentWpUserId, array $payload, ?array $uploadedFile = null): array
    {
        $method = sanitize_text_field((string) ($payload['payment_method'] ?? ''));
        if (!in_array($method, ['MTN_MOMO', 'ORANGE_MONEY'], true)) {
            throw new \RuntimeException('Only MTN_MOMO and ORANGE_MONEY are supported.');
        }

        $studentId = absint($payload['student_id'] ?? 0);
        $invoiceId = absint($payload['invoice_id'] ?? 0);
        $amount = (float) ($payload['amount_submitted'] ?? 0);
        $senderNumber = sanitize_text_field((string) ($payload['sender_number'] ?? ''));
        $txRef = strtoupper(trim(sanitize_text_field((string) ($payload['transaction_ref'] ?? ''))));
        $txDate = sanitize_text_field((string) ($payload['transaction_date'] ?? gmdate('Y-m-d')));

        if ($studentId <= 0 || $invoiceId <= 0 || $amount <= 0 || $senderNumber === '' || $txRef === '') {
            throw new \RuntimeException('Student, invoice, positive amount, sender number, and transaction reference are required.');
        }

        global $wpdb;

        $student = $wpdb->get_row(
            $wpdb->prepare("SELECT id, parent_id FROM {$wpdb->prefix}krr_students WHERE id = %d AND school_id = %d", $studentId, $schoolId),
            ARRAY_A
        );
        if (!$student) {
            throw new \RuntimeException('Student record not found in this school.');
        }

        $invoice = $wpdb->get_row(
            $wpdb->prepare("SELECT id, total_amount, confirmed_paid FROM {$wpdb->prefix}krr_student_invoices WHERE id = %d AND student_id = %d AND school_id = %d", $invoiceId, $studentId, $schoolId),
            ARRAY_A
        );
        if (!$invoice) {
            throw new \RuntimeException('Invoice does not belong to this student and school.');
        }

        $account = $wpdb->get_row(
            $wpdb->prepare("SELECT phone_number FROM {$wpdb->prefix}krr_school_payment_accounts WHERE school_id = %d AND method = %s AND is_active = 1", $schoolId, $method),
            ARRAY_A
        );
        if (!$account) {
            throw new \RuntimeException('Selected Mobile Money receiving account is not configured for this school.');
        }

        // Prevent duplicate transaction reference at submission stage as well.
        $dupConfirmed = (int) $wpdb->get_var(
            $wpdb->prepare("SELECT id FROM {$wpdb->prefix}krr_payment_transactions WHERE school_id = %d AND payment_method = %s AND transaction_ref = %s", $schoolId, $method, $txRef)
        );
        if ($dupConfirmed > 0) {
            throw new \RuntimeException('Duplicate transaction reference: this payment has already been confirmed.');
        }

        $dupPending = (int) $wpdb->get_var(
            $wpdb->prepare("SELECT id FROM {$wpdb->prefix}krr_payment_submissions WHERE school_id = %d AND payment_method = %s AND transaction_ref = %s AND status = 'PENDING_ADMINISTRATOR_VERIFICATION'", $schoolId, $method, $txRef)
        );
        if ($dupPending > 0) {
            throw new \RuntimeException('A pending verification submission with this transaction reference already exists.');
        }

        $storedFile = '';
        $storedMime = '';
        if ($uploadedFile && !empty($uploadedFile['tmp_name'])) {
            $saved = Security::store_private_upload($uploadedFile, 'proofs');
            $storedFile = $saved['stored_filename'];
            $storedMime = $saved['mime_type'];
        }

        $subRef = 'SUB-' . $schoolId . '-' . strtoupper(bin2hex(random_bytes(4)));

        // Pending submissions NEVER reduce invoice balances or revenue.
        $inserted = $wpdb->insert($wpdb->prefix . 'krr_payment_submissions', [
            'school_id' => $schoolId,
            'student_id' => $studentId,
            'invoice_id' => $invoiceId,
            'parent_wp_user_id' => $parentWpUserId,
            'submission_ref' => $subRef,
            'payment_method' => $method,
            'amount_submitted' => $amount,
            'sender_number' => $senderNumber,
            'receiving_account_number' => (string) $account['phone_number'],
            'transaction_ref' => $txRef,
            'transaction_date' => $txDate,
            'proof_filename' => $storedFile,
            'proof_mime' => $storedMime,
            'status' => 'PENDING_ADMINISTRATOR_VERIFICATION',
        ]);

        if ($inserted === false) {
            throw new \RuntimeException('Failed to record payment submission.');
        }

        $subId = (int) $wpdb->insert_id;
        Security::log_audit($schoolId, $parentWpUserId, 'payment_submission', (string) $subId, 'PAYMENT_PROOF_SUBMITTED', ['method' => $method, 'ref' => $txRef, 'amount' => $amount]);

        return [
            'submission_id' => $subId,
            'submission_ref' => $subRef,
            'status' => 'PENDING_ADMINISTRATOR_VERIFICATION',
        ];
    }

    public static function verify_submission(int $schoolId, int $submissionId, int $reviewerWpUserId, string $action, float $confirmedAmount = 0.0, string $note = ''): array
    {
        global $wpdb;
        $action = strtoupper(trim($action));
        if (!in_array($action, ['CONFIRM', 'REJECT', 'REQUEST_INFO'], true)) {
            throw new \InvalidArgumentException('Invalid verification action.');
        }

        $wpdb->query('START TRANSACTION');
        try {
            $sub = $wpdb->get_row(
                $wpdb->prepare(
                    "SELECT * FROM {$wpdb->prefix}krr_payment_submissions WHERE id = %d AND school_id = %d FOR UPDATE",
                    $submissionId,
                    $schoolId
                ),
                ARRAY_A
            );
            if (!$sub) {
                throw new \RuntimeException('Payment submission not found in this school.');
            }
            if ((string) $sub['status'] === 'CONFIRMED') {
                throw new \RuntimeException('This submission has already been confirmed (idempotency guard).');
            }

            if ($action !== 'CONFIRM') {
                $newStatus = $action === 'REJECT' ? 'REJECTED' : 'MORE_INFO_REQUESTED';
                $wpdb->update($wpdb->prefix . 'krr_payment_submissions', [
                    'status' => $newStatus,
                    'reviewer_note' => sanitize_textarea_field($note),
                    'reviewed_by' => $reviewerWpUserId,
                    'reviewed_at' => current_time('mysql', true),
                ], ['id' => $submissionId]);

                $wpdb->query('COMMIT');
                Security::log_audit($schoolId, $reviewerWpUserId, 'payment_submission', (string) $submissionId, 'PAYMENT_' . $newStatus, ['note' => $note]);
                return ['status' => $newStatus];
            }

            $finalAmount = $confirmedAmount > 0 ? $confirmedAmount : (float) $sub['amount_submitted'];
            if ($finalAmount <= 0) {
                throw new \RuntimeException('Confirmed amount must be greater than zero.');
            }

            // Duplicate transaction reference protection inside transaction
            $dupTx = (int) $wpdb->get_var(
                $wpdb->prepare(
                    "SELECT id FROM {$wpdb->prefix}krr_payment_transactions WHERE school_id = %d AND payment_method = %s AND transaction_ref = %s",
                    $schoolId,
                    (string) $sub['payment_method'],
                    (string) $sub['transaction_ref']
                )
            );
            if ($dupTx > 0) {
                throw new \RuntimeException('Duplicate transaction reference detected in confirmed ledger.');
            }

            $invoice = $wpdb->get_row(
                $wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_student_invoices WHERE id = %d AND school_id = %d FOR UPDATE", (int) $sub['invoice_id'], $schoolId),
                ARRAY_A
            );
            if (!$invoice) {
                throw new \RuntimeException('Linked student invoice not found.');
            }

            $prevPaid = (float) $invoice['confirmed_paid'];
            $totalDue = (float) $invoice['total_amount'];
            $prevBalance = max(0.0, $totalDue - $prevPaid);
            $newPaid = $prevPaid + $finalAmount;
            $remBalance = max(0.0, $totalDue - $newPaid);
            $invStatus = $newPaid >= $totalDue ? 'PAID' : 'PARTIALLY_PAID';

            $wpdb->update($wpdb->prefix . 'krr_payment_submissions', [
                'status' => 'CONFIRMED',
                'reviewer_note' => sanitize_textarea_field($note),
                'reviewed_by' => $reviewerWpUserId,
                'reviewed_at' => current_time('mysql', true),
            ], ['id' => $submissionId]);

            $wpdb->insert($wpdb->prefix . 'krr_payment_transactions', [
                'school_id' => $schoolId,
                'submission_id' => $submissionId,
                'student_id' => (int) $sub['student_id'],
                'invoice_id' => (int) $sub['invoice_id'],
                'transaction_ref' => (string) $sub['transaction_ref'],
                'payment_method' => (string) $sub['payment_method'],
                'amount_confirmed' => $finalAmount,
                'currency' => (string) $invoice['currency'],
                'confirmed_by' => $reviewerWpUserId,
            ]);
            $txId = (int) $wpdb->insert_id;

            $wpdb->update($wpdb->prefix . 'krr_student_invoices', [
                'confirmed_paid' => $newPaid,
                'status' => $invStatus,
            ], ['id' => (int) $invoice['id']]);

            $wpdb->insert($wpdb->prefix . 'krr_financial_ledger', [
                'school_id' => $schoolId,
                'student_id' => (int) $sub['student_id'],
                'invoice_id' => (int) $invoice['id'],
                'transaction_id' => $txId,
                'entry_type' => 'CREDIT_PAYMENT',
                'amount' => $finalAmount,
                'description' => sprintf('Confirmed %s payment (%s)', $sub['payment_method'], $sub['transaction_ref']),
                'created_by' => $reviewerWpUserId,
            ]);

            $reviewer = get_userdata($reviewerWpUserId);
            $defaultSig = $wpdb->get_row(
                $wpdb->prepare(
                    "SELECT signer_name, signer_title FROM {$wpdb->prefix}krr_administrator_signatures WHERE school_id = %d AND is_default = 1 ORDER BY id DESC LIMIT 1",
                    $schoolId
                ),
                ARRAY_A
            );
            $officerName = $defaultSig && !empty($defaultSig['signer_name'])
                ? (string) $defaultSig['signer_name']
                : ($reviewer ? (string) $reviewer->display_name : 'Authorized Officer');
            $officerTitle = $defaultSig && !empty($defaultSig['signer_title'])
                ? (string) $defaultSig['signer_title']
                : 'School Bursar / Authorized Officer';
            $receiptNo = 'RCP-' . $schoolId . '-' . gmdate('Y') . '-' . str_pad((string) $txId, 5, '0', STR_PAD_LEFT);
            $verifyCode = 'KRRV-' . strtoupper(bin2hex(random_bytes(6)));

            $wpdb->insert($wpdb->prefix . 'krr_official_receipts', [
                'school_id' => $schoolId,
                'transaction_id' => $txId,
                'student_id' => (int) $sub['student_id'],
                'receipt_number' => $receiptNo,
                'verification_code' => $verifyCode,
                'amount' => $finalAmount,
                'currency' => (string) $invoice['currency'],
                'amount_in_words' => self::amount_in_words($finalAmount, (string) $invoice['currency']),
                'previous_balance' => $prevBalance,
                'remaining_balance' => $remBalance,
                'payment_method' => (string) $sub['payment_method'],
                'transaction_ref' => (string) $sub['transaction_ref'],
                'issued_by_name' => $officerName,
                'issued_by_title' => $officerTitle,
                'status' => 'ISSUED',
            ]);
            $receiptId = (int) $wpdb->insert_id;

            $wpdb->query('COMMIT');
            Security::log_audit($schoolId, $reviewerWpUserId, 'official_receipt', (string) $receiptId, 'PAYMENT_CONFIRMED_RECEIPT_ISSUED', [
                'receipt_number' => $receiptNo,
                'verification_code' => $verifyCode,
                'amount' => $finalAmount,
            ]);

            return [
                'status' => 'CONFIRMED',
                'transaction_id' => $txId,
                'receipt_id' => $receiptId,
                'receipt_number' => $receiptNo,
                'verification_code' => $verifyCode,
            ];
        } catch (\Throwable $e) {
            $wpdb->query('ROLLBACK');
            throw $e;
        }
    }

    public static function record_refund_reversal(int $schoolId, int $transactionId, float $amount, string $reason, int $actorId): array
    {
        if ($amount <= 0 || trim($reason) === '') {
            throw new \RuntimeException('Positive refund amount and reason are required.');
        }

        global $wpdb;
        $wpdb->query('START TRANSACTION');
        try {
            $tx = $wpdb->get_row(
                $wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_payment_transactions WHERE id = %d AND school_id = %d FOR UPDATE", $transactionId, $schoolId),
                ARRAY_A
            );
            if (!$tx) {
                throw new \RuntimeException('Transaction not found.');
            }
            if ($amount > (float) $tx['amount_confirmed']) {
                throw new \RuntimeException('Refund exceeds original confirmed transaction amount.');
            }

            $receiptId = (int) $wpdb->get_var(
                $wpdb->prepare("SELECT id FROM {$wpdb->prefix}krr_official_receipts WHERE transaction_id = %d AND school_id = %d", $transactionId, $schoolId)
            );

            $wpdb->insert($wpdb->prefix . 'krr_refund_records', [
                'school_id' => $schoolId,
                'transaction_id' => $transactionId,
                'receipt_id' => $receiptId,
                'amount' => $amount,
                'reason' => sanitize_textarea_field($reason),
                'processed_by' => $actorId,
            ]);
            $refundId = (int) $wpdb->insert_id;

            $wpdb->insert($wpdb->prefix . 'krr_financial_ledger', [
                'school_id' => $schoolId,
                'student_id' => (int) $tx['student_id'],
                'invoice_id' => (int) $tx['invoice_id'],
                'transaction_id' => $transactionId,
                'entry_type' => 'DEBIT_REVERSAL',
                'amount' => -$amount,
                'description' => 'Traceable Reversal / Refund: ' . sanitize_text_field($reason),
                'created_by' => $actorId,
            ]);

            // Adjust invoice confirmed balance without deleting or overwriting historical transaction/receipt records.
            $inv = $wpdb->get_row(
                $wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_student_invoices WHERE id = %d FOR UPDATE", (int) $tx['invoice_id']),
                ARRAY_A
            );
            if ($inv) {
                $newPaid = max(0.0, (float) $inv['confirmed_paid'] - $amount);
                $status = $newPaid <= 0 ? 'UNPAID' : ($newPaid >= (float) $inv['total_amount'] ? 'PAID' : 'PARTIALLY_PAID');
                $wpdb->update($wpdb->prefix . 'krr_student_invoices', ['confirmed_paid' => $newPaid, 'status' => $status], ['id' => (int) $inv['id']]);
            }

            if ($receiptId > 0 && $amount >= (float) $tx['amount_confirmed']) {
                $wpdb->update($wpdb->prefix . 'krr_official_receipts', ['status' => 'REVERSED'], ['id' => $receiptId]);
            }

            $wpdb->query('COMMIT');
            Security::log_audit($schoolId, $actorId, 'refund', (string) $refundId, 'REFUND_REVERSAL_RECORDED', ['tx_id' => $transactionId, 'amount' => $amount]);
            return ['refund_id' => $refundId];
        } catch (\Throwable $e) {
            $wpdb->query('ROLLBACK');
            throw $e;
        }
    }

    public static function amount_in_words(float $amount, string $currency = 'XAF'): string
    {
        $whole = (int) round($amount);
        if (class_exists('\NumberFormatter')) {
            $fmt = new \NumberFormatter('en', \NumberFormatter::SPELLOUT);
            return ucfirst((string) $fmt->format($whole)) . ' ' . strtoupper($currency);
        }
        return number_format($whole, 0, '.', ',') . ' ' . strtoupper($currency);
    }

    public static function render_printable_receipt_html(int $receiptId, int $schoolId): string
    {
        global $wpdb;
        $row = $wpdb->get_row(
            $wpdb->prepare(
                "SELECT r.*, s.name AS school_name, s.address AS school_address, s.phone AS school_phone,
                        s.email AS school_email, s.registration_number AS school_reg_no, s.logo_attachment_id, s.signature_attachment_id,
                        st.full_name AS student_name, st.student_reg_no
                 FROM {$wpdb->prefix}krr_official_receipts r
                 JOIN {$wpdb->prefix}krr_schools s ON s.id = r.school_id
                 JOIN {$wpdb->prefix}krr_students st ON st.id = r.student_id
                 WHERE r.id = %d AND r.school_id = %d",
                $receiptId,
                $schoolId
            ),
            ARRAY_A
        );
        if (!$row) {
            return '<p>Receipt not found.</p>';
        }

        $defaultSig = $wpdb->get_row(
            $wpdb->prepare(
                "SELECT signature_attachment_id FROM {$wpdb->prefix}krr_administrator_signatures WHERE school_id = %d AND is_default = 1 ORDER BY id DESC LIMIT 1",
                $schoolId
            ),
            ARRAY_A
        );
        $sigAttachId = $defaultSig && !empty($defaultSig['signature_attachment_id'])
            ? (int) $defaultSig['signature_attachment_id']
            : (int) ($row['signature_attachment_id'] ?? 0);

        $logoUrl = !empty($row['logo_attachment_id']) ? wp_get_attachment_image_url((int) $row['logo_attachment_id'], 'medium') : '';
        $sigUrl = $sigAttachId > 0 ? wp_get_attachment_image_url($sigAttachId, 'medium') : '';
        $verifyUrl = home_url('/?krr_verify=' . rawurlencode((string) $row['verification_code']));

        ob_start();
        ?>
        <div class="krr-a4-receipt" style="max-width:780px;margin:20px auto;padding:32px;background:#fff;border:1px solid #cbd5e1;font-family:sans-serif;color:#0f172a;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f2942;padding-bottom:16px;">
            <div>
              <?php if ($logoUrl) : ?>
                <img src="<?= esc_url($logoUrl) ?>" alt="<?= esc_attr((string) $row['school_name']) ?>" style="max-height:64px;margin-bottom:8px;" />
              <?php endif; ?>
              <h2 style="margin:0;color:#0f2942;"><?= esc_html((string) $row['school_name']) ?></h2>
              <?php if (!empty($row['school_address'])) : ?><div><?= esc_html((string) $row['school_address']) ?></div><?php endif; ?>
              <?php if (!empty($row['school_phone']) || !empty($row['school_email'])) : ?>
                <div><?= esc_html(trim($row['school_phone'] . ' ' . $row['school_email'])) ?></div>
              <?php endif; ?>
              <?php if (!empty($row['school_reg_no'])) : ?><div><small>Reg No: <?= esc_html((string) $row['school_reg_no']) ?></small></div><?php endif; ?>
            </div>
            <div style="text-align:right;">
              <div style="font-size:18px;font-weight:700;color:#0f2942;">OFFICIAL PAYMENT RECEIPT</div>
              <div><strong>Receipt #:</strong> <?= esc_html((string) $row['receipt_number']) ?></div>
              <div><strong>Verification Code:</strong> <code><?= esc_html((string) $row['verification_code']) ?></code></div>
              <div><strong>Status:</strong> <?= esc_html((string) $row['status']) ?></div>
              <div><strong>Date:</strong> <?= esc_html((string) $row['issued_at']) ?></div>
            </div>
          </div>

          <table style="width:100%;border-collapse:collapse;margin:20px 0;">
            <tr><td style="padding:8px;border:1px solid #e2e8f0;"><strong>Student Name</strong></td><td style="padding:8px;border:1px solid #e2e8f0;"><?= esc_html((string) $row['student_name']) ?></td></tr>
            <tr><td style="padding:8px;border:1px solid #e2e8f0;"><strong>Admission Number</strong></td><td style="padding:8px;border:1px solid #e2e8f0;"><?= esc_html((string) $row['student_reg_no']) ?></td></tr>
            <tr><td style="padding:8px;border:1px solid #e2e8f0;"><strong>Payment Method</strong></td><td style="padding:8px;border:1px solid #e2e8f0;"><?= esc_html((string) $row['payment_method']) ?></td></tr>
            <tr><td style="padding:8px;border:1px solid #e2e8f0;"><strong>Transaction Ref</strong></td><td style="padding:8px;border:1px solid #e2e8f0;"><?= esc_html((string) $row['transaction_ref']) ?></td></tr>
            <tr><td style="padding:8px;border:1px solid #e2e8f0;"><strong>Amount Paid</strong></td><td style="padding:8px;border:1px solid #e2e8f0;font-weight:700;"><?= esc_html(number_format((float) $row['amount'], 0) . ' ' . $row['currency']) ?></td></tr>
            <tr><td style="padding:8px;border:1px solid #e2e8f0;"><strong>Amount in Words</strong></td><td style="padding:8px;border:1px solid #e2e8f0;"><?= esc_html((string) $row['amount_in_words']) ?></td></tr>
            <tr><td style="padding:8px;border:1px solid #e2e8f0;"><strong>Previous Balance</strong></td><td style="padding:8px;border:1px solid #e2e8f0;"><?= esc_html(number_format((float) $row['previous_balance'], 0) . ' ' . $row['currency']) ?></td></tr>
            <tr><td style="padding:8px;border:1px solid #e2e8f0;"><strong>Outstanding Balance</strong></td><td style="padding:8px;border:1px solid #e2e8f0;"><?= esc_html(number_format((float) $row['remaining_balance'], 0) . ' ' . $row['currency']) ?></td></tr>
          </table>

          <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:24px;">
            <div>
              <div><small>Verify online: <a href="<?= esc_url($verifyUrl) ?>"><?= esc_html((string) $row['verification_code']) ?></a></small></div>
            </div>
            <div style="text-align:right;">
              <?php if ($sigUrl) : ?>
                <img src="<?= esc_url($sigUrl) ?>" alt="Authorized Signature" style="max-height:54px;display:block;margin-left:auto;" />
              <?php endif; ?>
              <div><strong><?= esc_html((string) $row['issued_by_name']) ?></strong></div>
              <div><small><?= esc_html((string) $row['issued_by_title']) ?></small></div>
            </div>
          </div>
          <div style="margin-top:16px;text-align:right;" class="no-print">
            <button type="button" onclick="window.print()" style="padding:8px 16px;background:#0f2942;color:#fff;border:0;border-radius:6px;cursor:pointer;">Print / Save as PDF</button>
          </div>
        </div>
        <?php
        return (string) ob_get_clean();
    }

    public static function create_fee_structure(int $schoolId, int $classId, string $category, string $title, float $amount, string $currency, string $dueDate, bool $allowInstallments, int $actorId): int
    {
        $cleanTitle = sanitize_text_field($title);
        if ($cleanTitle === '' || $amount <= 0) {
            throw new \RuntimeException('Fee title and positive amount are required.');
        }

        global $wpdb;
        $wpdb->insert($wpdb->prefix . 'krr_fee_structures', [
            'school_id' => $schoolId,
            'class_id' => $classId,
            'category' => strtoupper(sanitize_text_field($category ?: 'TUITION')),
            'title' => $cleanTitle,
            'amount' => round($amount, 2),
            'currency' => strtoupper(sanitize_text_field($currency ?: 'XAF')),
            'due_date' => $dueDate !== '' ? sanitize_text_field($dueDate) : null,
            'allow_installments' => $allowInstallments ? 1 : 0,
        ]);
        $feeId = (int) $wpdb->insert_id;

        Security::log_audit($schoolId, $actorId, 'fee_structure', (string) $feeId, 'FEE_STRUCTURE_CREATED', ['title' => $cleanTitle, 'amount' => $amount]);
        return $feeId;
    }

    public static function create_installment_plan(int $schoolId, int $feeStructureId, string $title, int $count, string $firstDueDate, int $actorId): array
    {
        $cleanTitle = sanitize_text_field($title);
        $count = max(2, min(12, $count));
        if ($cleanTitle === '') {
            throw new \RuntimeException('Installment plan title is required.');
        }

        global $wpdb;
        $fee = $feeStructureId > 0
            ? $wpdb->get_row($wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_fee_structures WHERE id = %d AND school_id = %d", $feeStructureId, $schoolId), ARRAY_A)
            : null;
        if ($feeStructureId > 0 && !$fee) {
            throw new \RuntimeException('Selected fee structure does not belong to this school.');
        }

        $currency = $fee ? (string) $fee['currency'] : 'XAF';
        $wpdb->insert($wpdb->prefix . 'krr_installment_plans', [
            'school_id' => $schoolId,
            'fee_structure_id' => $feeStructureId,
            'title' => $cleanTitle,
            'installment_count' => $count,
            'currency' => $currency,
            'is_active' => 1,
        ]);
        $planId = (int) $wpdb->insert_id;

        $invoices = $feeStructureId > 0
            ? ($wpdb->get_results($wpdb->prepare("SELECT id, student_id, total_amount FROM {$wpdb->prefix}krr_student_invoices WHERE school_id = %d AND fee_structure_id = %d", $schoolId, $feeStructureId), ARRAY_A) ?: [])
            : ($wpdb->get_results($wpdb->prepare("SELECT id, student_id, total_amount FROM {$wpdb->prefix}krr_student_invoices WHERE school_id = %d AND status != 'PAID'", $schoolId), ARRAY_A) ?: []);

        $baseTs = strtotime($firstDueDate !== '' ? $firstDueDate : gmdate('Y-m-d')) ?: time();
        $schedulesCreated = 0;
        foreach ($invoices as $inv) {
            $perTranche = round(((float) $inv['total_amount']) / $count, 2);
            for ($i = 1; $i <= $count; $i++) {
                $dueTs = strtotime('+' . (($i - 1) * 30) . ' days', $baseTs);
                $wpdb->insert($wpdb->prefix . 'krr_installment_schedules', [
                    'school_id' => $schoolId,
                    'plan_id' => $planId,
                    'student_id' => (int) $inv['student_id'],
                    'invoice_id' => (int) $inv['id'],
                    'installment_number' => $i,
                    'due_date' => gmdate('Y-m-d', $dueTs ?: time()),
                    'amount_due' => $perTranche,
                    'amount_paid' => 0.00,
                    'status' => 'PENDING',
                ]);
                $schedulesCreated++;
            }
        }

        Security::log_audit($schoolId, $actorId, 'installment_plan', (string) $planId, 'INSTALLMENT_PLAN_CREATED', ['count' => $count, 'schedules' => $schedulesCreated]);
        return ['plan_id' => $planId, 'schedules_created' => $schedulesCreated];
    }

    public static function save_admin_signature(int $schoolId, int $wpUserId, string $signerName, string $signerTitle, int $attachmentId, bool $isDefault, int $actorId): int
    {
        $cleanName = sanitize_text_field($signerName);
        $cleanTitle = sanitize_text_field($signerTitle ?: 'Principal / Bursar');
        if ($cleanName === '') {
            throw new \RuntimeException('Signer full name is required.');
        }

        if ($attachmentId > 0 && !wp_attachment_is_image($attachmentId)) {
            throw new \RuntimeException('Signature attachment ID must reference a valid uploaded image in the WordPress Media Library.');
        }

        global $wpdb;
        $table = $wpdb->prefix . 'krr_administrator_signatures';
        if ($isDefault) {
            $wpdb->update($table, ['is_default' => 0], ['school_id' => $schoolId]);
            if ($attachmentId > 0) {
                $wpdb->update($wpdb->prefix . 'krr_schools', ['signature_attachment_id' => $attachmentId], ['id' => $schoolId]);
            }
        }

        $wpdb->insert($table, [
            'school_id' => $schoolId,
            'wp_user_id' => $wpUserId > 0 ? $wpUserId : $actorId,
            'signer_name' => $cleanName,
            'signer_title' => $cleanTitle,
            'signature_attachment_id' => $attachmentId,
            'is_default' => $isDefault ? 1 : 0,
        ]);
        $sigId = (int) $wpdb->insert_id;

        Security::log_audit($schoolId, $actorId, 'signature', (string) $sigId, 'ADMIN_SIGNATURE_SAVED', ['signer' => $cleanName, 'default' => $isDefault]);
        return $sigId;
    }
}
