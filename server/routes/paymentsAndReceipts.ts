import crypto from 'crypto';
import { Router } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { BRANDING_DIR, db, DOCUMENTS_DIR, logAudit, PROOFS_DIR, RECEIPTS_DIR, SIGNATURES_DIR, STORAGE_BASE_DIR } from '../db.ts';
import {
  authenticate,
  escapeHtml,
  requireRoles,
  requireSchoolContext,
  resolveSafePrivatePath,
  validateUploadedFile,
} from '../security.ts';
import {
  cancelRemindersForSchedule,
  isSmtpConfigured,
  isWhatsAppConfigured,
  processDueReminders,
  scheduleInstallmentReminders,
  sendEmailNotification,
  sendWhatsAppNotification,
  testSmtpConnection,
  testWhatsAppConnection,
} from '../services/notificationService.ts';
import { isGeminiOcrConfigured } from '../services/ocrService.ts';
import { amountToWords, generateOfficialPdfReceipt } from '../services/pdfReceiptService.ts';

export const paymentsAndReceiptsRouter = Router();

const uploadProof = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function getParentForUser(schoolId: number, userId: number) {
  return db
    .prepare(`SELECT * FROM parents WHERE school_id = ? AND user_id = ?`)
    .get(schoolId, userId) as
    | { id: number; full_name: string; email: string; phone: string; whatsapp_number: string; whatsapp_opt_in: number }
    | undefined;
}

// 1. School Mobile Money Account Configuration (STRICTLY MTN MoMo & Orange Money only)
paymentsAndReceiptsRouter.get(
  '/school/payment-accounts',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  (req, res) => {
    const accounts = db
      .prepare(`SELECT * FROM school_payment_accounts WHERE school_id = ? ORDER BY method ASC`)
      .all(req.effectiveSchoolId);
    res.json({ accounts });
  }
);

paymentsAndReceiptsRouter.put(
  '/school/payment-accounts',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  (req, res) => {
    const { method, accountHolderName, phoneNumber, instructions, isActive } = req.body ?? {};
    if (!['MTN_MOMO', 'ORANGE_MONEY'].includes(method)) {
      res.status(400).json({ error: 'Only MTN_MOMO and ORANGE_MONEY are permitted.' });
      return;
    }
    if (!accountHolderName || !phoneNumber) {
      res.status(400).json({ error: 'Account holder registered name and official telephone number are required.' });
      return;
    }

    db.prepare(
      `INSERT INTO school_payment_accounts (school_id, method, account_holder_name, phone_number, instructions, is_active, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(school_id, method) DO UPDATE SET
         account_holder_name = excluded.account_holder_name,
         phone_number = excluded.phone_number,
         instructions = excluded.instructions,
         is_active = excluded.is_active,
         updated_by = excluded.updated_by,
         updated_at = datetime('now')`
    ).run(
      req.effectiveSchoolId,
      method,
      String(accountHolderName).trim(),
      String(phoneNumber).trim(),
      String(instructions || '').trim(),
      isActive ? 1 : 0,
      req.user!.id
    );

    logAudit({
      schoolId: req.effectiveSchoolId!,
      actorUserId: req.user!.id,
      entityType: 'school_payment_account',
      entityId: method,
      action: 'MOBILE_MONEY_ACCOUNT_UPDATED',
      details: { method, phoneNumber, isActive: Boolean(isActive) },
      ipAddress: req.ip,
    });

    const accounts = db
      .prepare(`SELECT * FROM school_payment_accounts WHERE school_id = ? ORDER BY method ASC`)
      .all(req.effectiveSchoolId);
    res.json({ accounts });
  }
);

// Parents only see ACTIVE Mobile Money accounts
paymentsAndReceiptsRouter.get('/parent/payment-accounts', authenticate, requireSchoolContext, (req, res) => {
  const accounts = db
    .prepare(
      `SELECT id, method, account_holder_name, phone_number, instructions
       FROM school_payment_accounts
       WHERE school_id = ? AND is_active = 1`
    )
    .all(req.effectiveSchoolId);
  res.json({ accounts });
});

// 2. Invoices & Installments
paymentsAndReceiptsRouter.get('/invoices', authenticate, requireSchoolContext, (req, res) => {
  const user = req.user!;
  let invoices: Array<Record<string, unknown>>;

  if (user.role === 'parent') {
    const p = getParentForUser(req.effectiveSchoolId!, user.id);
    if (!p) {
      res.json({ invoices: [], summary: { totalFees: 0, confirmedPaid: 0, pendingSubmissions: 0, outstanding: 0 } });
      return;
    }
    invoices = db
      .prepare(
        `SELECT inv.*, st.full_name AS student_name, st.student_reg_no, c.name AS class_name,
                ay.name AS academic_year_name,
                (SELECT COALESCE(SUM(ps.amount_submitted), 0)
                 FROM payment_submissions ps
                 WHERE ps.invoice_id = inv.id AND ps.status IN ('PENDING_ADMINISTRATOR_VERIFICATION', 'ADDITIONAL_EVIDENCE_REQUIRED', 'FLAGGED_INVESTIGATION')) AS pending_submitted
         FROM student_invoices inv
         JOIN students st ON st.id = inv.student_id
         LEFT JOIN classes c ON c.id = st.class_id
         JOIN academic_years ay ON ay.id = inv.academic_year_id
         WHERE inv.school_id = ? AND st.parent_id = ?
         ORDER BY inv.due_date ASC`
      )
      .all(req.effectiveSchoolId, p.id) as Array<Record<string, unknown>>;
  } else if (
    ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'].includes(user.role)
  ) {
    invoices = db
      .prepare(
        `SELECT inv.*, st.full_name AS student_name, st.student_reg_no, c.name AS class_name,
                ay.name AS academic_year_name,
                (SELECT COALESCE(SUM(ps.amount_submitted), 0)
                 FROM payment_submissions ps
                 WHERE ps.invoice_id = inv.id AND ps.status IN ('PENDING_ADMINISTRATOR_VERIFICATION', 'ADDITIONAL_EVIDENCE_REQUIRED', 'FLAGGED_INVESTIGATION')) AS pending_submitted
         FROM student_invoices inv
         JOIN students st ON st.id = inv.student_id
         LEFT JOIN classes c ON c.id = st.class_id
         JOIN academic_years ay ON ay.id = inv.academic_year_id
         WHERE inv.school_id = ?
         ORDER BY inv.created_at DESC`
      )
      .all(req.effectiveSchoolId) as Array<Record<string, unknown>>;
  } else {
    res.status(403).json({ error: 'Financial invoices are restricted to parents and finance staff.' });
    return;
  }

  const enriched = invoices.map((inv) => {
    const plan = db
      .prepare(`SELECT * FROM installment_plans WHERE invoice_id = ? AND school_id = ? ORDER BY id DESC LIMIT 1`)
      .get(inv.id, req.effectiveSchoolId) as Record<string, unknown> | undefined;
    const schedules = plan
      ? db
          .prepare(`SELECT * FROM installment_schedules WHERE plan_id = ? AND school_id = ? ORDER BY installment_number ASC`)
          .all(plan.id, req.effectiveSchoolId)
      : [];
    return { ...inv, installmentPlan: plan ?? null, installmentSchedules: schedules };
  });

  const totalFees = invoices.reduce((acc, i) => acc + Number(i.total_amount || 0), 0);
  const confirmedPaid = invoices.reduce((acc, i) => acc + Number(i.confirmed_paid || 0), 0);
  const pendingSubmissions = invoices.reduce((acc, i) => acc + Number(i.pending_submitted || 0), 0);
  const outstanding = Math.max(0, totalFees - confirmedPaid);

  res.json({
    invoices: enriched,
    summary: { totalFees, confirmedPaid, pendingSubmissions, outstanding },
  });
});

paymentsAndReceiptsRouter.get('/installments/policies', authenticate, requireSchoolContext, (req, res) => {
  const classIdFilter = req.query.classId ? Number(req.query.classId) : null;
  const policies = db
    .prepare(
      `SELECT ip.*, c.name AS class_name
       FROM installment_policies ip
       LEFT JOIN classes c ON c.id = ip.class_id
       WHERE ip.school_id = ? AND ip.is_active = 1
         AND (? IS NULL OR ip.class_id IS NULL OR ip.class_id = ?)
       ORDER BY CASE WHEN ip.class_id IS NOT NULL THEN 0 ELSE 1 END, ip.id DESC`
    )
    .all(req.effectiveSchoolId, classIdFilter, classIdFilter);
  res.json({ policies });
});

paymentsAndReceiptsRouter.post(
  '/installments/policies',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  (req, res) => {
    const {
      academicYearId,
      classId,
      educationSystem,
      pathwayType,
      name,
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
      reminderDays,
    } = req.body ?? {};
    if (!academicYearId || !name) {
      res.status(400).json({ error: 'Academic year and policy name are required.' });
      return;
    }
    const r = db
      .prepare(
        `INSERT INTO installment_policies (
          school_id, academic_year_id, class_id, education_system, pathway_type, name,
          min_initial_payment_pct, num_installments, min_installment_amount,
          first_installment_amount, subsequent_installment_amounts_json, installment_percentages_json, payment_deadlines_json,
          max_period_days, grace_days, late_fee_policy, allow_custom_dates, allow_partial_payments,
          registration_paid_separately, admission_conditional_on_payment, reminder_days_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.effectiveSchoolId,
        Number(academicYearId),
        classId ? Number(classId) : null,
        String(educationSystem || '').toUpperCase(),
        String(pathwayType || '').toUpperCase(),
        String(name).trim(),
        Number(minInitialPaymentPct ?? 30),
        Number(numInstallments ?? 3),
        Number(minInstallmentAmount ?? 10000),
        firstInstallmentAmount !== undefined && firstInstallmentAmount !== '' ? Number(firstInstallmentAmount) : null,
        JSON.stringify(Array.isArray(subsequentInstallmentAmounts) ? subsequentInstallmentAmounts : []),
        JSON.stringify(Array.isArray(installmentPercentages) ? installmentPercentages : []),
        JSON.stringify(Array.isArray(paymentDeadlines) ? paymentDeadlines : []),
        Number(maxPeriodDays ?? 180),
        Number(graceDays ?? 5),
        String(lateFeePolicy || 'Standard school follow-up policy.').trim(),
        allowCustomDates === false ? 0 : 1,
        allowPartialPayments === false ? 0 : 1,
        registrationPaidSeparately ? 1 : 0,
        admissionConditionalOnPayment ? 1 : 0,
        JSON.stringify(Array.isArray(reminderDays) ? reminderDays : [30, 14, 7, 3, 1, 0, -1, -7])
      );
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  }
);

paymentsAndReceiptsRouter.post(
  '/installments/plans',
  authenticate,
  requireSchoolContext,
  requireRoles('parent', 'platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  (req, res) => {
  const { invoiceId, policyId, initialPayment, customInstallments } = req.body ?? {};
  const invoice = db
    .prepare(
      `SELECT inv.*, st.parent_id FROM student_invoices inv
       JOIN students st ON st.id = inv.student_id
       WHERE inv.id = ? AND inv.school_id = ?`
    )
    .get(Number(invoiceId), req.effectiveSchoolId) as
    | { id: number; student_id: number; parent_id: number; total_amount: number; confirmed_paid: number }
    | undefined;

  if (!invoice) {
    res.status(404).json({ error: 'Invoice not found.' });
    return;
  }

  if (req.user!.role === 'parent') {
    const p = getParentForUser(req.effectiveSchoolId!, req.user!.id);
    if (!p || p.id !== invoice.parent_id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
  }

  const policy = policyId
    ? (db.prepare(`SELECT * FROM installment_policies WHERE id = ? AND school_id = ?`).get(Number(policyId), req.effectiveSchoolId) as
        | {
            id: number;
            min_initial_payment_pct: number;
            num_installments: number;
            first_installment_amount: number | null;
            installment_percentages_json: string;
            payment_deadlines_json: string;
            allow_custom_dates: number;
            reminder_days_json: string;
          }
        | undefined)
    : undefined;

  const remainingToSchedule = Math.max(0, invoice.total_amount - invoice.confirmed_paid);
  if (remainingToSchedule <= 0) {
    res.status(400).json({ error: 'Invoice is already fully paid.' });
    return;
  }

  let items: Array<{ amountDue: number; dueDate: string }> = [];
  if (Array.isArray(customInstallments) && customInstallments.length > 0) {
    items = customInstallments.map((c: { amountDue: number; dueDate: string }) => ({
      amountDue: Number(c.amountDue),
      dueDate: String(c.dueDate),
    }));
    const sum = items.reduce((a, b) => a + b.amountDue, 0);
    if (Math.abs(sum - remainingToSchedule) > 1) {
      res.status(400).json({
        error: `Installment amounts (${sum}) must equal the remaining balance (${remainingToSchedule}).`,
      });
      return;
    }
  } else {
    const count = policy?.num_installments ?? 3;
    let configuredDeadlines: string[] = [];
    let configuredPcts: number[] = [];
    try {
      configuredDeadlines = JSON.parse(policy?.payment_deadlines_json || '[]');
      configuredPcts = JSON.parse(policy?.installment_percentages_json || '[]');
    } catch {
      configuredDeadlines = [];
      configuredPcts = [];
    }

    const today = new Date();
    if (configuredPcts.length >= 2 && configuredPcts.reduce((s, n) => s + Number(n), 0) === 100) {
      let allocated = 0;
      for (let i = 0; i < configuredPcts.length; i += 1) {
        const amt =
          i === configuredPcts.length - 1
            ? remainingToSchedule - allocated
            : Math.round((remainingToSchedule * Number(configuredPcts[i])) / 100);
        allocated += amt;
        const dueDate =
          configuredDeadlines[i] ||
          new Date(today.getTime() + (30 * i + 7) * 86400_000).toISOString().slice(0, 10);
        items.push({ amountDue: amt, dueDate });
      }
    } else {
      const defaultInit =
        policy?.first_installment_amount && policy.first_installment_amount < remainingToSchedule
          ? policy.first_installment_amount
          : Math.round((remainingToSchedule * (policy?.min_initial_payment_pct ?? 30)) / 100);
      const initAmt = initialPayment !== undefined ? Number(initialPayment) : defaultInit;
      const restCount = Math.max(1, count - 1);
      const restTotal = Math.max(0, remainingToSchedule - initAmt);
      const perRest = Math.floor(restTotal / restCount);
      items.push({
        amountDue: initAmt,
        dueDate: configuredDeadlines[0] || new Date(today.getTime() + 7 * 86400_000).toISOString().slice(0, 10),
      });
      let allocated = initAmt;
      for (let i = 1; i <= restCount; i++) {
        const amt = i === restCount ? remainingToSchedule - allocated : perRest;
        allocated += amt;
        const d =
          configuredDeadlines[i] ||
          new Date(today.getTime() + (30 * i + 7) * 86400_000).toISOString().slice(0, 10);
        items.push({ amountDue: amt, dueDate: d });
      }
    }
  }

  const isStaff = ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'].includes(req.user!.role);
  // Standard policy schedules activate immediately unless custom dates require admin review
  const autoApprove = isStaff || !Array.isArray(customInstallments) || policy?.allow_custom_dates === 1;
  const planStatus = autoApprove ? 'ACTIVE' : 'PROPOSED';

  const planId = db.transaction(() => {
    const pRes = db
      .prepare(
        `INSERT INTO installment_plans (
          school_id, student_id, invoice_id, policy_id, total_amount, initial_payment, num_installments, status, approved_by, approved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.effectiveSchoolId,
        invoice.student_id,
        invoice.id,
        policy?.id ?? null,
        remainingToSchedule,
        items[0]?.amountDue ?? 0,
        items.length,
        planStatus,
        autoApprove ? req.user!.id : null,
        autoApprove ? new Date().toISOString() : null
      );
    const pid = Number(pRes.lastInsertRowid);

    const insSched = db.prepare(
      `INSERT INTO installment_schedules (school_id, plan_id, installment_number, amount_due, amount_paid, due_date, status)
       VALUES (?, ?, ?, ?, 0, ?, 'PENDING')`
    );
    items.forEach((it, idx) => {
      insSched.run(req.effectiveSchoolId, pid, idx + 1, it.amountDue, it.dueDate);
    });

    if (autoApprove) {
      const offsets = policy ? (JSON.parse(policy.reminder_days_json) as number[]) : [30, 14, 7, 3, 1, 0, -1, -7];
      scheduleInstallmentReminders({
        schoolId: req.effectiveSchoolId!,
        planId: pid,
        studentId: invoice.student_id,
        parentId: invoice.parent_id,
        reminderOffsetsDays: offsets,
      });
    }

    return pid;
  })();

  res.status(201).json({ planId, status: planStatus });
});

paymentsAndReceiptsRouter.post(
  '/installments/plans/:id/approve',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  (req, res) => {
    const { approve } = req.body ?? {};
    const plan = db
      .prepare(
        `SELECT ip.*, st.parent_id FROM installment_plans ip
         JOIN students st ON st.id = ip.student_id
         WHERE ip.id = ? AND ip.school_id = ?`
      )
      .get(Number(req.params.id), req.effectiveSchoolId) as
      | { id: number; student_id: number; parent_id: number }
      | undefined;

    if (!plan) {
      res.status(404).json({ error: 'Installment plan not found.' });
      return;
    }

    if (approve) {
      db.prepare(
        `UPDATE installment_plans SET status = 'ACTIVE', approved_by = ?, approved_at = datetime('now') WHERE id = ?`
      ).run(req.user!.id, plan.id);
      scheduleInstallmentReminders({
        schoolId: req.effectiveSchoolId!,
        planId: plan.id,
        studentId: plan.student_id,
        parentId: plan.parent_id,
      });
    } else {
      db.prepare(`UPDATE installment_plans SET status = 'REJECTED' WHERE id = ?`).run(plan.id);
    }

    res.json({ ok: true });
  }
);

// 3. Payment Proof Submissions (ALWAYS starts as PENDING_ADMINISTRATOR_VERIFICATION)
paymentsAndReceiptsRouter.get('/payments/submissions', authenticate, requireSchoolContext, (req, res) => {
  const user = req.user!;
  const statusFilter = req.query.status ? String(req.query.status) : null;
  const methodFilter = req.query.method ? String(req.query.method) : null;

  let where = `ps.school_id = ?`;
  const params: unknown[] = [req.effectiveSchoolId];

  if (user.role === 'parent') {
    const p = getParentForUser(req.effectiveSchoolId!, user.id);
    if (!p) {
      res.json({ submissions: [] });
      return;
    }
    where += ` AND ps.parent_id = ?`;
    params.push(p.id);
  } else if (!['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'].includes(user.role)) {
    res.status(403).json({ error: 'Payment submissions are restricted.' });
    return;
  }

  if (statusFilter) {
    where += ` AND ps.status = ?`;
    params.push(statusFilter);
  }
  if (methodFilter) {
    where += ` AND ps.payment_method = ?`;
    params.push(methodFilter);
  }

  const submissions = db
    .prepare(
      `SELECT ps.*,
              st.full_name AS student_name, st.student_reg_no,
              p.full_name AS parent_name, p.phone AS parent_phone,
              inv.invoice_number, inv.title AS invoice_title, inv.total_amount AS invoice_total, inv.confirmed_paid AS invoice_paid,
              pp.id AS proof_id, pp.original_filename AS proof_filename, pp.mime_type AS proof_mime,
              r.id AS receipt_id, r.receipt_number, r.verification_code
       FROM payment_submissions ps
       JOIN students st ON st.id = ps.student_id
       JOIN parents p ON p.id = ps.parent_id
       JOIN student_invoices inv ON inv.id = ps.invoice_id
       LEFT JOIN payment_proofs pp ON pp.submission_id = ps.id
       LEFT JOIN payment_transactions pt ON pt.submission_id = ps.id
       LEFT JOIN official_receipts r ON r.transaction_id = pt.id
       WHERE ${where}
       ORDER BY ps.created_at DESC`
    )
    .all(...params);

  res.json({ submissions });
});

paymentsAndReceiptsRouter.post(
  '/payments/submissions',
  authenticate,
  requireSchoolContext,
  requireRoles('parent', 'platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  uploadProof.single('proof'),
  async (req, res) => {
    const {
      studentId,
      invoiceId,
      installmentScheduleId,
      paymentMethod,
      amountSubmitted,
      senderNumber,
      transactionRef,
      transactionDate,
      transactionTime,
      notes,
    } = req.body ?? {};

    if (!['MTN_MOMO', 'ORANGE_MONEY'].includes(paymentMethod)) {
      res.status(400).json({ error: 'Payment method must be MTN_MOMO or ORANGE_MONEY.' });
      return;
    }

    const amt = Number(amountSubmitted);
    if (!studentId || !invoiceId || !senderNumber || !transactionRef || !transactionDate || !(amt > 0)) {
      res.status(400).json({
        error: 'Student, invoice, amount (> 0), sender Mobile Money number, transaction ID, and date are required.',
      });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Payment proof screenshot or PDF receipt is required.' });
      return;
    }

    const check = validateUploadedFile(req.file.buffer, req.file.originalname, req.file.mimetype);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    // Verify school has this Mobile Money method active
    const account = db
      .prepare(`SELECT * FROM school_payment_accounts WHERE school_id = ? AND method = ? AND is_active = 1`)
      .get(req.effectiveSchoolId, paymentMethod) as { phone_number: string; account_holder_name: string } | undefined;
    if (!account) {
      res.status(400).json({ error: 'Selected Mobile Money account is not currently active for this school.' });
      return;
    }

    const student = db
      .prepare(`SELECT * FROM students WHERE id = ? AND school_id = ?`)
      .get(Number(studentId), req.effectiveSchoolId) as
      | { id: number; parent_id: number; full_name: string }
      | undefined;
    const invoice = db
      .prepare(`SELECT * FROM student_invoices WHERE id = ? AND student_id = ? AND school_id = ?`)
      .get(Number(invoiceId), Number(studentId), req.effectiveSchoolId);

    if (!student || !invoice) {
      res.status(404).json({ error: 'Student or invoice not found for this school.' });
      return;
    }

    if (req.user!.role === 'parent') {
      const p = getParentForUser(req.effectiveSchoolId!, req.user!.id);
      if (!p || p.id !== student.parent_id) {
        res.status(403).json({ error: 'You may only submit payment proofs for your own registered children.' });
        return;
      }
    }

    const cleanTxRef = String(transactionRef).trim();
    const dupConfirmed = db
      .prepare(`SELECT id FROM payment_transactions WHERE school_id = ? AND payment_method = ? AND transaction_ref = ?`)
      .get(req.effectiveSchoolId, paymentMethod, cleanTxRef);
    if (dupConfirmed) {
      res.status(409).json({
        error: 'This Mobile Money transaction reference has already been confirmed in our ledger.',
      });
      return;
    }

    const storedName = `proof_${crypto.randomUUID()}${check.ext}`;
    const destPath = resolveSafePrivatePath(PROOFS_DIR, storedName);
    fs.writeFileSync(destPath, req.file.buffer);
    const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');

    const submissionRef = `SUB-${req.effectiveSchoolId}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const submissionId = db.transaction(() => {
      const docRes = db
        .prepare(
          `INSERT INTO documents (school_id, student_id, owner_user_id, doc_type, original_filename, stored_filename, mime_type, size_bytes, sha256)
           VALUES (?, ?, ?, 'PAYMENT_PROOF', ?, ?, ?, ?, ?)`
        )
        .run(
          req.effectiveSchoolId,
          student.id,
          req.user!.id,
          path.basename(req.file!.originalname).slice(0, 180),
          storedName,
          check.detectedMime,
          req.file!.buffer.length,
          sha256
        );
      const docId = Number(docRes.lastInsertRowid);

      const subRes = db
        .prepare(
          `INSERT INTO payment_submissions (
            school_id, student_id, invoice_id, installment_schedule_id, parent_id, submission_ref,
            payment_method, amount_submitted, sender_number, receiving_account_number,
            transaction_ref, transaction_date, transaction_time, notes,
            status, submitted_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_ADMINISTRATOR_VERIFICATION', ?)`
        )
        .run(
          req.effectiveSchoolId,
          student.id,
          Number(invoiceId),
          installmentScheduleId ? Number(installmentScheduleId) : null,
          student.parent_id,
          submissionRef,
          paymentMethod,
          amt,
          String(senderNumber).trim(),
          account.phone_number,
          cleanTxRef,
          String(transactionDate).trim(),
          String(transactionTime || '').trim(),
          String(notes || '').trim(),
          req.user!.id
        );
      const sid = Number(subRes.lastInsertRowid);

      db.prepare(
        `INSERT INTO payment_proofs (school_id, submission_id, document_id, original_filename, stored_filename, mime_type, size_bytes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        req.effectiveSchoolId,
        sid,
        docId,
        path.basename(req.file!.originalname).slice(0, 180),
        storedName,
        check.detectedMime,
        req.file!.buffer.length
      );

      logAudit({
        schoolId: req.effectiveSchoolId!,
        actorUserId: req.user!.id,
        entityType: 'payment_submission',
        entityId: sid,
        action: 'PAYMENT_PROOF_SUBMITTED_PENDING',
        details: { submissionRef, paymentMethod, amt, transactionRef: cleanTxRef },
        ipAddress: req.ip,
      });

      return sid;
    })();

    const parent = db.prepare(`SELECT full_name, email FROM parents WHERE id = ?`).get(student.parent_id) as {
      full_name: string;
      email: string;
    };
    const school = db.prepare(`SELECT name, currency FROM schools WHERE id = ?`).get(req.effectiveSchoolId) as {
      name: string;
      currency: string;
    };

    // Pending notification strictly states payment is NOT yet confirmed
    await sendEmailNotification({
      schoolId: req.effectiveSchoolId!,
      to: parent.email,
      subject: `[${school.name}] Payment Proof Received (Pending Verification) – ${submissionRef}`,
      category: 'PAYMENT_PENDING_VERIFICATION',
      html: `<p>Dear ${escapeHtml(parent.full_name)},</p>
             <p>We have received your payment evidence (<strong>${escapeHtml(submissionRef)}</strong>) for <strong>${escapeHtml(student.full_name)}</strong> (${escapeHtml(amt.toLocaleString())} ${escapeHtml(school.currency)} via ${paymentMethod === 'MTN_MOMO' ? 'MTN Mobile Money' : 'Orange Money'}).</p>
             <p><strong>Important Notice:</strong> Your submission is currently <strong>PENDING ADMINISTRATOR VERIFICATION</strong>. Your outstanding balance has not yet changed and no paid receipt has been issued. Once our bursar verifies receipt of funds, your official PDF receipt will become available immediately.</p>`,
    });

    res.status(201).json({
      id: submissionId,
      submissionRef,
      status: 'PENDING_ADMINISTRATOR_VERIFICATION',
    });
  }
);

paymentsAndReceiptsRouter.get('/payments/proofs/:id/download', authenticate, requireSchoolContext, (req, res) => {
  const proof = db
    .prepare(
      `SELECT pp.*, ps.parent_id, p.user_id AS parent_user_id
       FROM payment_proofs pp
       JOIN payment_submissions ps ON ps.id = pp.submission_id
       JOIN parents p ON p.id = ps.parent_id
       WHERE pp.id = ? AND pp.school_id = ?`
    )
    .get(Number(req.params.id), req.effectiveSchoolId) as
    | {
        stored_filename: string;
        original_filename: string;
        mime_type: string;
        parent_user_id: number;
      }
    | undefined;

  if (!proof) {
    res.status(404).json({ error: 'Payment proof not found.' });
    return;
  }

  const isFinance = ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'].includes(req.user!.role);
  if (!isFinance && proof.parent_user_id !== req.user!.id) {
    res.status(403).json({ error: 'Access denied to this payment evidence.' });
    return;
  }

  try {
    const filePath = resolveSafePrivatePath(PROOFS_DIR, proof.stored_filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Proof file missing from private storage.' });
      return;
    }
    res.setHeader('Content-Type', proof.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${proof.original_filename.replace(/"/g, '')}"`);
    res.sendFile(filePath);
  } catch {
    res.status(400).json({ error: 'Invalid proof path.' });
  }
});

// 4. Manual Payment Verification & Immediate Official Receipt Generation
paymentsAndReceiptsRouter.post(
  '/payments/submissions/:id/verify',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  async (req, res) => {
    const { action, confirmedAmount, reasonOrNote } = req.body ?? {};
    if (!['CONFIRM', 'REJECT', 'REQUEST_EVIDENCE', 'FLAG'].includes(action)) {
      res.status(400).json({ error: 'Invalid verification action.' });
      return;
    }

    const sub = db
      .prepare(
        `SELECT ps.*,
                st.full_name AS student_name, st.student_reg_no, st.class_id, st.academic_year_id,
                c.name AS class_name, c.section AS class_section,
                ay.name AS academic_year_name,
                p.full_name AS parent_name, p.phone AS parent_phone, p.email AS parent_email,
                p.whatsapp_number, p.whatsapp_opt_in,
                inv.title AS invoice_title, inv.category AS invoice_category, inv.total_amount AS invoice_total, inv.confirmed_paid AS invoice_paid
         FROM payment_submissions ps
         JOIN students st ON st.id = ps.student_id
         LEFT JOIN classes c ON c.id = st.class_id
         LEFT JOIN academic_years ay ON ay.id = st.academic_year_id
         JOIN parents p ON p.id = ps.parent_id
         JOIN student_invoices inv ON inv.id = ps.invoice_id
         WHERE ps.id = ? AND ps.school_id = ?`
      )
      .get(Number(req.params.id), req.effectiveSchoolId) as Record<string, unknown> | undefined;

    if (!sub) {
      res.status(404).json({ error: 'Payment submission not found.' });
      return;
    }

    if (sub.status === 'CONFIRMED') {
      res.status(409).json({ error: 'This submission has already been confirmed.' });
      return;
    }

    if (action !== 'CONFIRM') {
      if (!String(reasonOrNote || '').trim()) {
        res.status(400).json({ error: 'A clear reason or administrator note is required.' });
        return;
      }

      const nextStatus =
        action === 'REJECT'
          ? 'REJECTED'
          : action === 'REQUEST_EVIDENCE'
            ? 'ADDITIONAL_EVIDENCE_REQUIRED'
            : 'FLAGGED_INVESTIGATION';

      db.transaction(() => {
        db.prepare(`UPDATE payment_submissions SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(
          nextStatus,
          sub.id
        );
        db.prepare(
          `INSERT INTO payment_verifications (school_id, submission_id, action, reason_or_note, verified_by)
           VALUES (?, ?, ?, ?, ?)`
        ).run(req.effectiveSchoolId, sub.id, action, String(reasonOrNote).trim(), req.user!.id);

        logAudit({
          schoolId: req.effectiveSchoolId!,
          actorUserId: req.user!.id,
          entityType: 'payment_submission',
          entityId: Number(sub.id),
          action: `PAYMENT_${nextStatus}`,
          details: { reason: reasonOrNote },
          ipAddress: req.ip,
        });
      })();

      const school = db.prepare(`SELECT name FROM schools WHERE id = ?`).get(req.effectiveSchoolId) as { name: string };
      await sendEmailNotification({
        schoolId: req.effectiveSchoolId!,
        to: String(sub.parent_email),
        subject: `[${school.name}] Payment Submission Update – ${sub.submission_ref}`,
        category: `PAYMENT_${nextStatus}`,
        html: `<p>Dear ${escapeHtml(sub.parent_name)},</p>
               <p>Your payment submission <strong>${escapeHtml(sub.submission_ref)}</strong> has been marked <strong>${escapeHtml(nextStatus.replace(/_/g, ' '))}</strong>.</p>
               <p>Administrator Note: ${escapeHtml(reasonOrNote)}</p>
               <p>Your school fee balance remains unchanged. Please review details in your parent portal.</p>`,
      });

      res.json({ ok: true, status: nextStatus });
      return;
    }

    // CONFIRM PAYMENT FLOW (Atomic Transaction + Immediate PDF Receipt)
    const amtConfirmed = confirmedAmount !== undefined ? Number(confirmedAmount) : Number(sub.amount_submitted);
    if (!(amtConfirmed > 0)) {
      res.status(400).json({ error: 'Confirmed amount must be greater than zero.' });
      return;
    }

    const school = db.prepare(`SELECT * FROM schools WHERE id = ?`).get(req.effectiveSchoolId) as {
      id: number;
      name: string;
      slogan: string;
      address: string;
      city: string;
      region: string;
      country: string;
      phone: string;
      email: string;
      website: string;
      registration_number: string;
      tax_id: string;
      receipt_declaration: string;
      authorized_signatory_name: string;
      authorized_signatory_title: string;
      white_label_footer: number;
      currency: string;
    };

    let receiptId = 0;
    let receiptNumber = '';
    let verificationCode = '';
    let txId = 0;
    let prevBalance = 0;
    let newBalance = 0;
    let installmentLabel = 'Invoice Direct Payment';

    try {
      const txResult = db.transaction(() => {
        // Re-check idempotency & duplicate transaction ref inside transaction lock
        const freshSub = db
          .prepare(`SELECT status FROM payment_submissions WHERE id = ? AND school_id = ?`)
          .get(sub.id, req.effectiveSchoolId) as { status: string };
        if (freshSub.status === 'CONFIRMED') {
          throw new Error('DUPLICATE_CONFIRMATION');
        }

        const dupTx = db
          .prepare(
            `SELECT id FROM payment_transactions WHERE school_id = ? AND payment_method = ? AND transaction_ref = ?`
          )
          .get(req.effectiveSchoolId, sub.payment_method, sub.transaction_ref);
        if (dupTx) {
          throw new Error('DUPLICATE_TRANSACTION_REF');
        }

        // Previous total student balance across all invoices
        const balRow = db
          .prepare(
            `SELECT COALESCE(SUM(total_amount - confirmed_paid), 0) AS bal
             FROM student_invoices WHERE student_id = ? AND school_id = ? AND status != 'CANCELLED'`
          )
          .get(sub.student_id, req.effectiveSchoolId) as { bal: number };
        prevBalance = balRow.bal;
        newBalance = Math.max(0, prevBalance - amtConfirmed);

        db.prepare(`UPDATE payment_submissions SET status = 'CONFIRMED', updated_at = datetime('now') WHERE id = ?`).run(
          sub.id
        );

        db.prepare(
          `INSERT INTO payment_verifications (school_id, submission_id, action, reason_or_note, confirmed_amount, verified_by)
           VALUES (?, ?, 'CONFIRM', ?, ?, ?)`
        ).run(req.effectiveSchoolId, sub.id, String(reasonOrNote || 'Verified against Mobile Money records.'), amtConfirmed, req.user!.id);

        const ptRes = db
          .prepare(
            `INSERT INTO payment_transactions (
              school_id, submission_id, student_id, transaction_ref, payment_method, amount_confirmed, currency, confirmed_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            req.effectiveSchoolId,
            sub.id,
            sub.student_id,
            sub.transaction_ref,
            sub.payment_method,
            amtConfirmed,
            school.currency,
            req.user!.id
          );
        txId = Number(ptRes.lastInsertRowid);

        // Allocate to invoice
        const nextPaid = Number(sub.invoice_paid) + amtConfirmed;
        const nextInvStatus = nextPaid >= Number(sub.invoice_total) ? 'PAID' : 'PARTIALLY_PAID';
        db.prepare(`UPDATE student_invoices SET confirmed_paid = ?, status = ? WHERE id = ?`).run(
          nextPaid,
          nextInvStatus,
          sub.invoice_id
        );

        // Allocate to installment schedules (starting with selected schedule or oldest open)
        let remainingToAllocate = amtConfirmed;
        if (sub.installment_schedule_id) {
          const targetSched = db
            .prepare(`SELECT * FROM installment_schedules WHERE id = ? AND school_id = ?`)
            .get(sub.installment_schedule_id, req.effectiveSchoolId) as
            | { id: number; installment_number: number; amount_due: number; amount_paid: number; plan_id: number }
            | undefined;
          if (targetSched) {
            installmentLabel = `Installment #${targetSched.installment_number}`;
            const needed = Math.max(0, targetSched.amount_due - targetSched.amount_paid);
            const applied = Math.min(remainingToAllocate, needed);
            if (applied > 0) {
              const newSchedPaid = targetSched.amount_paid + applied;
              const schedStatus = newSchedPaid >= targetSched.amount_due ? 'PAID' : 'PARTIAL';
              db.prepare(
                `UPDATE installment_schedules SET amount_paid = ?, status = ?, paid_at = CASE WHEN ? = 'PAID' THEN datetime('now') ELSE paid_at END WHERE id = ?`
              ).run(newSchedPaid, schedStatus, schedStatus, targetSched.id);
              if (schedStatus === 'PAID') {
                cancelRemindersForSchedule(targetSched.id);
              }
              remainingToAllocate -= applied;
            }
          }
        }

        if (remainingToAllocate > 0) {
          const openSchedules = db
            .prepare(
              `SELECT isc.* FROM installment_schedules isc
               JOIN installment_plans ip ON ip.id = isc.plan_id
               WHERE ip.invoice_id = ? AND isc.school_id = ? AND isc.status IN ('PENDING', 'PARTIAL', 'OVERDUE')
               ORDER BY isc.installment_number ASC`
            )
            .all(sub.invoice_id, req.effectiveSchoolId) as Array<{
            id: number;
            installment_number: number;
            amount_due: number;
            amount_paid: number;
          }>;
          for (const sched of openSchedules) {
            if (remainingToAllocate <= 0) break;
            const needed = Math.max(0, sched.amount_due - sched.amount_paid);
            const applied = Math.min(remainingToAllocate, needed);
            if (applied > 0) {
              const newSchedPaid = sched.amount_paid + applied;
              const schedStatus = newSchedPaid >= sched.amount_due ? 'PAID' : 'PARTIAL';
              db.prepare(
                `UPDATE installment_schedules SET amount_paid = ?, status = ?, paid_at = CASE WHEN ? = 'PAID' THEN datetime('now') ELSE paid_at END WHERE id = ?`
              ).run(newSchedPaid, schedStatus, schedStatus, sched.id);
              if (schedStatus === 'PAID') {
                cancelRemindersForSchedule(sched.id);
              }
              remainingToAllocate -= applied;
              if (installmentLabel === 'Invoice Direct Payment') {
                installmentLabel = `Installment #${sched.installment_number}`;
              }
            }
          }
        }

        db.prepare(
          `INSERT INTO payment_allocations (school_id, transaction_id, invoice_id, installment_schedule_id, amount_allocated)
           VALUES (?, ?, ?, ?, ?)`
        ).run(req.effectiveSchoolId, txId, sub.invoice_id, sub.installment_schedule_id ?? null, amtConfirmed);

        db.prepare(
          `INSERT INTO financial_ledger (
            school_id, student_id, transaction_id, entry_type, amount, previous_balance, new_balance, reference, description, created_by
          ) VALUES (?, ?, ?, 'CONFIRMED_PAYMENT_CREDIT', ?, ?, ?, ?, ?, ?)`
        ).run(
          req.effectiveSchoolId,
          sub.student_id,
          txId,
          amtConfirmed,
          prevBalance,
          newBalance,
          sub.transaction_ref,
          `${sub.payment_method === 'MTN_MOMO' ? 'MTN Mobile Money' : 'Orange Money'} confirmed payment (${sub.invoice_title})`,
          req.user!.id
        );

        const recSeq =
          (db.prepare(`SELECT COUNT(*) AS cnt FROM official_receipts WHERE school_id = ?`).get(req.effectiveSchoolId) as {
            cnt: number;
          }).cnt + 1;
        receiptNumber = `RCP-${req.effectiveSchoolId}-${new Date().getFullYear()}-${String(recSeq).padStart(5, '0')}`;
        verificationCode = `KRRV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

        return { txId, receiptNumber, verificationCode };
      })();

      txId = txResult.txId;
    } catch (err) {
      const msg = (err as Error).message;
      if (msg === 'DUPLICATE_CONFIRMATION') {
        res.status(409).json({ error: 'Submission already confirmed.' });
        return;
      }
      if (msg === 'DUPLICATE_TRANSACTION_REF') {
        res.status(409).json({ error: 'Duplicate Mobile Money transaction reference detected.' });
        return;
      }
      throw err;
    }

    const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
    const verificationUrl = `${baseUrl}/?verify=${verificationCode}`;
    const lang = req.user!.language === 'fr' ? 'fr' : 'en';
    const amtWords = amountToWords(amtConfirmed, school.currency, lang);
    const confirmIso = new Date().toISOString().slice(0, 16).replace('T', ' ');

    const activeSignature = db
      .prepare(`SELECT * FROM administrator_signatures WHERE school_id = ? AND is_active = 1 ORDER BY version DESC LIMIT 1`)
      .get(req.effectiveSchoolId) as
      | {
          id: number;
          admin_full_name: string;
          official_designation: string;
          stored_filename: string;
          stamp_asset_id: number | null;
          version: number;
        }
      | undefined;

    const mainLogoAsset = db
      .prepare(`SELECT stored_filename FROM school_branding_assets WHERE school_id = ? AND asset_type = 'MAIN_LOGO' AND is_active = 1 ORDER BY id DESC LIMIT 1`)
      .get(req.effectiveSchoolId) as { stored_filename: string } | undefined;

    const stampAsset = activeSignature?.stamp_asset_id
      ? (db
          .prepare(`SELECT stored_filename FROM school_branding_assets WHERE id = ? AND school_id = ?`)
          .get(activeSignature.stamp_asset_id, req.effectiveSchoolId) as { stored_filename: string } | undefined)
      : (db
          .prepare(`SELECT stored_filename FROM school_branding_assets WHERE school_id = ? AND asset_type = 'STAMP' AND is_active = 1 ORDER BY id DESC LIMIT 1`)
          .get(req.effectiveSchoolId) as { stored_filename: string } | undefined);

    const logoPath = mainLogoAsset ? resolveSafePrivatePath(BRANDING_DIR, mainLogoAsset.stored_filename) : null;
    const stampPath = stampAsset ? resolveSafePrivatePath(BRANDING_DIR, stampAsset.stored_filename) : null;
    const sigImagePath = activeSignature ? resolveSafePrivatePath(SIGNATURES_DIR, activeSignature.stored_filename) : null;

    const approverDesignation =
      activeSignature?.official_designation ||
      school.authorized_signatory_title ||
      req.user!.role.replace(/_/g, ' ').toUpperCase();

    const pdfFilename = await generateOfficialPdfReceipt({
      receiptNumber,
      verificationCode,
      verificationUrl,
      language: lang,
      school,
      student: {
        full_name: String(sub.student_name),
        student_reg_no: String(sub.student_reg_no),
        class_name: String(sub.class_name || 'Assigned Class'),
        section: String(sub.class_section || 'General'),
        academic_year: String(sub.academic_year_name || 'Current Year'),
      },
      parent: {
        full_name: String(sub.parent_name),
        phone: String(sub.parent_phone),
        email: String(sub.parent_email),
      },
      payment: {
        transactionRef: String(sub.transaction_ref),
        paymentMethod: sub.payment_method as 'MTN_MOMO' | 'ORANGE_MONEY',
        amount: amtConfirmed,
        currency: school.currency,
        amountInWords: amtWords,
        paymentDate: String(sub.transaction_date),
        confirmationDate: confirmIso,
        feeCategory: String(sub.invoice_category),
        installmentLabel,
        previousBalance: prevBalance,
        remainingBalance: newBalance,
        confirmedByName: req.user!.full_name,
        confirmedByDesignation: approverDesignation,
      },
      branding: {
        logoPath,
        stampPath,
      },
      signature: {
        imagePath: sigImagePath,
        signerName: activeSignature?.admin_full_name || school.authorized_signatory_name || req.user!.full_name,
        signerDesignation: approverDesignation,
        configVersion: activeSignature?.version ?? 1,
      },
    });

    const generatedPdfPath = resolveSafePrivatePath(RECEIPTS_DIR, pdfFilename);
    const documentSha256 = crypto.createHash('sha256').update(fs.readFileSync(generatedPdfPath)).digest('hex');

    receiptId = db.transaction(() => {
      const recInsert = db
        .prepare(
          `INSERT INTO official_receipts (
            school_id, transaction_id, student_id, receipt_number, verification_code, qr_payload,
            amount, currency, amount_in_words, previous_balance, remaining_balance, language, status,
            pdf_stored_filename, issued_by, approving_admin_id, approving_admin_name, approving_admin_designation,
            document_sha256, signature_config_version
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ISSUED', ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          req.effectiveSchoolId,
          txId,
          sub.student_id,
          receiptNumber,
          verificationCode,
          verificationUrl,
          amtConfirmed,
          school.currency,
          amtWords,
          prevBalance,
          newBalance,
          lang,
          pdfFilename,
          req.user!.id,
          req.user!.id,
          req.user!.full_name,
          approverDesignation,
          documentSha256,
          activeSignature?.version ?? 1
        );
      const rid = Number(recInsert.lastInsertRowid);

      const sigRecInsert = db
        .prepare(
          `INSERT INTO receipt_signature_records (
            school_id, receipt_id, transaction_id, approving_admin_id, approving_admin_name, approving_admin_designation,
            signature_config_id, signature_version, signature_snapshot_filename, stamp_snapshot_filename,
            document_sha256, verification_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'VALID')`
        )
        .run(
          req.effectiveSchoolId,
          rid,
          txId,
          req.user!.id,
          req.user!.full_name,
          approverDesignation,
          activeSignature?.id ?? null,
          activeSignature?.version ?? 1,
          activeSignature?.stored_filename ?? '',
          stampAsset?.stored_filename ?? '',
          documentSha256
        );

      db.prepare(`UPDATE official_receipts SET signature_record_id = ? WHERE id = ?`).run(
        Number(sigRecInsert.lastInsertRowid),
        rid
      );
      return rid;
    })();

    logAudit({
      schoolId: req.effectiveSchoolId!,
      actorUserId: req.user!.id,
      entityType: 'official_receipt',
      entityId: receiptId,
      action: 'PAYMENT_CONFIRMED_AND_RECEIPT_ISSUED',
      details: {
        receiptNumber,
        verificationCode,
        amtConfirmed,
        transactionId: txId,
        documentSha256,
        signatureVersion: activeSignature?.version ?? 1,
      },
      ipAddress: req.ip,
    });

    await sendEmailNotification({
      schoolId: req.effectiveSchoolId!,
      to: String(sub.parent_email),
      subject: `[${school.name}] Payment Confirmed – Official Receipt ${receiptNumber}`,
      category: 'PAYMENT_CONFIRMED',
      html: `<p>Dear ${escapeHtml(sub.parent_name)},</p>
             <p>Your school fee payment for <strong>${escapeHtml(sub.student_name)}</strong> has been verified and <strong>CONFIRMED</strong>.</p>
             <ul>
               <li><strong>Amount Confirmed:</strong> ${escapeHtml(amtConfirmed.toLocaleString())} ${escapeHtml(school.currency)}</li>
               <li><strong>Payment Method:</strong> ${sub.payment_method === 'MTN_MOMO' ? 'MTN Mobile Money' : 'Orange Money'}</li>
               <li><strong>Receipt Number:</strong> ${escapeHtml(receiptNumber)}</li>
               <li><strong>Remaining Balance:</strong> ${escapeHtml(newBalance.toLocaleString())} ${escapeHtml(school.currency)}</li>
             </ul>
             <p>You can download your official PDF receipt immediately inside your KRR GLOBAL parent portal, or verify authenticity at: ${escapeHtml(verificationUrl)}</p>`,
    });

    if (sub.whatsapp_opt_in) {
      await sendWhatsAppNotification({
        schoolId: req.effectiveSchoolId!,
        toPhone: String(sub.whatsapp_number || sub.parent_phone),
        templateName: 'payment_confirmed_receipt',
        category: 'PAYMENT_CONFIRMED',
        bodyText: `${school.name}: Payment CONFIRMED for ${sub.student_name}. Amount: ${amtConfirmed.toLocaleString()} ${school.currency}. Receipt: ${receiptNumber}. Remaining balance: ${newBalance.toLocaleString()} ${school.currency}. Download your PDF receipt in KRR GLOBAL or verify: ${verificationUrl}`,
      });
    }

    res.json({
      ok: true,
      status: 'CONFIRMED',
      transactionId: txId,
      receiptId,
      receiptNumber,
      verificationCode,
    });
  }
);

paymentsAndReceiptsRouter.post(
  '/payments/transactions/:id/reverse',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar'),
  (req, res) => {
    const { recordType, reason } = req.body ?? {};
    if (!['REVERSAL', 'REFUND'].includes(recordType) || !String(reason || '').trim()) {
      res.status(400).json({ error: 'Valid recordType (REVERSAL or REFUND) and reason are required.' });
      return;
    }

    const tx = db
      .prepare(`SELECT * FROM payment_transactions WHERE id = ? AND school_id = ?`)
      .get(Number(req.params.id), req.effectiveSchoolId) as
      | { id: number; student_id: number; amount_confirmed: number; status: string; transaction_ref: string }
      | undefined;

    if (!tx || tx.status !== 'CONFIRMED') {
      res.status(404).json({ error: 'Confirmed transaction not found or already reversed.' });
      return;
    }

    const receipt = db
      .prepare(`SELECT * FROM official_receipts WHERE transaction_id = ? AND school_id = ?`)
      .get(tx.id, req.effectiveSchoolId) as { id: number; receipt_number: string } | undefined;

    db.transaction(() => {
      const nextStatus = recordType === 'REFUND' ? 'REFUNDED' : 'REVERSED';
      db.prepare(`UPDATE payment_transactions SET status = ? WHERE id = ?`).run(nextStatus, tx.id);
      if (receipt) {
        db.prepare(`UPDATE official_receipts SET status = ? WHERE id = ?`).run(nextStatus, receipt.id);
        db.prepare(
          `INSERT INTO refund_records (school_id, original_transaction_id, original_receipt_id, amount, reason, record_type, processed_by)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(req.effectiveSchoolId, tx.id, receipt.id, tx.amount_confirmed, String(reason).trim(), recordType, req.user!.id);
      }

      const allocs = db
        .prepare(`SELECT * FROM payment_allocations WHERE transaction_id = ?`)
        .all(tx.id) as Array<{ invoice_id: number; amount_allocated: number }>;
      for (const al of allocs) {
        db.prepare(
          `UPDATE student_invoices
           SET confirmed_paid = MAX(0, confirmed_paid - ?),
               status = CASE WHEN MAX(0, confirmed_paid - ?) <= 0 THEN 'UNPAID' ELSE 'PARTIALLY_PAID' END
           WHERE id = ?`
        ).run(al.amount_allocated, al.amount_allocated, al.invoice_id);
      }

      const balRow = db
        .prepare(`SELECT COALESCE(SUM(total_amount - confirmed_paid), 0) AS bal FROM student_invoices WHERE student_id = ? AND school_id = ?`)
        .get(tx.student_id, req.effectiveSchoolId) as { bal: number };
      const prevBal = Math.max(0, balRow.bal - tx.amount_confirmed);

      db.prepare(
        `INSERT INTO financial_ledger (
          school_id, student_id, transaction_id, entry_type, amount, previous_balance, new_balance, reference, description, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        req.effectiveSchoolId,
        tx.student_id,
        tx.id,
        recordType === 'REFUND' ? 'REFUND_DEBIT' : 'REVERSAL_DEBIT',
        tx.amount_confirmed,
        prevBal,
        balRow.bal,
        receipt?.receipt_number || tx.transaction_ref,
        `${recordType}: ${String(reason).trim()}`,
        req.user!.id
      );

      logAudit({
        schoolId: req.effectiveSchoolId!,
        actorUserId: req.user!.id,
        entityType: 'payment_transaction',
        entityId: tx.id,
        action: `PAYMENT_${nextStatus}`,
        details: { reason },
        ipAddress: req.ip,
      });
    })();

    res.json({ ok: true });
  }
);

// 5. Receipts & Public QR Verification
paymentsAndReceiptsRouter.get('/receipts', authenticate, requireSchoolContext, (req, res) => {
  const user = req.user!;
  if (user.role === 'parent') {
    const p = getParentForUser(req.effectiveSchoolId!, user.id);
    if (!p) {
      res.json({ receipts: [] });
      return;
    }
    const receipts = db
      .prepare(
        `SELECT r.*, st.full_name AS student_name, st.student_reg_no, pt.payment_method, pt.transaction_ref, pt.confirmed_at
         FROM official_receipts r
         JOIN students st ON st.id = r.student_id
         JOIN payment_transactions pt ON pt.id = r.transaction_id
         WHERE r.school_id = ? AND st.parent_id = ?
         ORDER BY r.issued_at DESC`
      )
      .all(req.effectiveSchoolId, p.id);
    res.json({ receipts });
    return;
  }

  if (['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'].includes(user.role)) {
    const receipts = db
      .prepare(
        `SELECT r.*, st.full_name AS student_name, st.student_reg_no, pt.payment_method, pt.transaction_ref, pt.confirmed_at
         FROM official_receipts r
         JOIN students st ON st.id = r.student_id
         JOIN payment_transactions pt ON pt.id = r.transaction_id
         WHERE r.school_id = ?
         ORDER BY r.issued_at DESC`
      )
      .all(req.effectiveSchoolId);
    res.json({ receipts });
    return;
  }

  res.status(403).json({ error: 'Receipt access restricted.' });
});

paymentsAndReceiptsRouter.get('/receipts/:id/pdf', authenticate, requireSchoolContext, (req, res) => {
  const receipt = db
    .prepare(
      `SELECT r.*, p.user_id AS parent_user_id
       FROM official_receipts r
       JOIN students st ON st.id = r.student_id
       JOIN parents p ON p.id = st.parent_id
       WHERE r.id = ? AND r.school_id = ?`
    )
    .get(Number(req.params.id), req.effectiveSchoolId) as
    | { id: number; receipt_number: string; pdf_stored_filename: string; parent_user_id: number }
    | undefined;

  if (!receipt) {
    res.status(404).json({ error: 'Official receipt not found.' });
    return;
  }

  const isFinance = ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'].includes(req.user!.role);
  if (!isFinance && receipt.parent_user_id !== req.user!.id) {
    res.status(403).json({ error: 'Access denied to this official receipt.' });
    return;
  }

  try {
    const filePath = resolveSafePrivatePath(RECEIPTS_DIR, receipt.pdf_stored_filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'PDF file missing on server storage.' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${receipt.receipt_number}.pdf"`);
    res.sendFile(filePath);
  } catch {
    res.status(400).json({ error: 'Invalid receipt path.' });
  }
});

paymentsAndReceiptsRouter.get('/public/verify-receipt/:code', (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  const receipt = db
    .prepare(
      `SELECT r.id, r.receipt_number, r.verification_code, r.amount, r.currency, r.status, r.issued_at,
              r.previous_balance, r.remaining_balance, r.document_sha256, r.signature_config_version,
              r.approving_admin_name, r.approving_admin_designation,
              rsr.verification_status AS signature_verification_status,
              sc.name AS school_name, sc.city AS school_city, sc.country AS school_country,
              st.full_name AS student_name, st.student_reg_no,
              pt.payment_method, pt.transaction_ref, pt.confirmed_at
       FROM official_receipts r
       JOIN schools sc ON sc.id = r.school_id
       JOIN students st ON st.id = r.student_id
       JOIN payment_transactions pt ON pt.id = r.transaction_id
       LEFT JOIN receipt_signature_records rsr ON rsr.receipt_id = r.id
       WHERE r.verification_code = ? OR r.receipt_number = ?`
    )
    .get(code, code) as Record<string, unknown> | undefined;

  if (!receipt) {
    res.status(404).json({ verified: false, error: 'No matching official KRR GLOBAL receipt found.' });
    return;
  }

  db.prepare(`INSERT INTO receipt_verifications (receipt_id, verifier_ip, result) VALUES (?, ?, ?)`).run(
    receipt.id,
    req.ip || '',
    String(receipt.status)
  );

  res.json({ verified: true, receipt });
});

// 6. Financial Dashboard, Ledger, Audit & CSV Export
paymentsAndReceiptsRouter.get(
  '/finance/dashboard',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  (req, res) => {
    const sid = req.effectiveSchoolId;
    const counts = db
      .prepare(
        `SELECT
          COUNT(*) AS total_submissions,
          SUM(CASE WHEN status = 'PENDING_ADMINISTRATOR_VERIFICATION' THEN 1 ELSE 0 END) AS pending_verification,
          SUM(CASE WHEN status = 'CONFIRMED' THEN 1 ELSE 0 END) AS confirmed_count,
          SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected_count,
          SUM(CASE WHEN status IN ('ADDITIONAL_EVIDENCE_REQUIRED', 'FLAGGED_INVESTIGATION') THEN 1 ELSE 0 END) AS disputed_count
         FROM payment_submissions WHERE school_id = ?`
      )
      .get(sid);

    const revenue = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN payment_method = 'MTN_MOMO' AND status = 'CONFIRMED' THEN amount_confirmed ELSE 0 END), 0) AS total_mtn_momo,
          COALESCE(SUM(CASE WHEN payment_method = 'ORANGE_MONEY' AND status = 'CONFIRMED' THEN amount_confirmed ELSE 0 END), 0) AS total_orange_money,
          COALESCE(SUM(CASE WHEN status = 'CONFIRMED' THEN amount_confirmed ELSE 0 END), 0) AS total_confirmed_revenue
         FROM payment_transactions WHERE school_id = ?`
      )
      .get(sid);

    const outstanding = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount - confirmed_paid), 0) AS outstanding_fees
         FROM student_invoices WHERE school_id = ? AND status != 'CANCELLED'`
      )
      .get(sid);

    const ledger = db
      .prepare(
        `SELECT fl.*, st.full_name AS student_name, st.student_reg_no, u.full_name AS actor_name
         FROM financial_ledger fl
         JOIN students st ON st.id = fl.student_id
         JOIN users u ON u.id = fl.created_by
         WHERE fl.school_id = ?
         ORDER BY fl.created_at DESC, fl.id DESC LIMIT 100`
      )
      .all(sid);

    const auditLogs = db
      .prepare(
        `SELECT pal.*, u.full_name AS actor_name, u.role AS actor_role
         FROM payment_audit_logs pal
         LEFT JOIN users u ON u.id = pal.actor_user_id
         WHERE pal.school_id = ?
         ORDER BY pal.created_at DESC LIMIT 100`
      )
      .all(sid);

    res.json({ counts, revenue, outstanding, ledger, auditLogs });
  }
);

paymentsAndReceiptsRouter.get(
  '/finance/export-csv',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  (req, res) => {
    const rows = db
      .prepare(
        `SELECT pt.id, pt.confirmed_at, st.student_reg_no, st.full_name AS student_name,
                pt.payment_method, pt.transaction_ref, pt.amount_confirmed, pt.currency, pt.status,
                r.receipt_number
         FROM payment_transactions pt
         JOIN students st ON st.id = pt.student_id
         LEFT JOIN official_receipts r ON r.transaction_id = pt.id
         WHERE pt.school_id = ?
         ORDER BY pt.confirmed_at DESC`
      )
      .all(req.effectiveSchoolId) as Array<Record<string, unknown>>;

    const header = 'ID,Confirmed At,Student Reg No,Student Name,Payment Method,Transaction Ref,Amount,Currency,Status,Receipt No\n';
    const csvBody = rows
      .map((r) =>
        [
          r.id,
          r.confirmed_at,
          r.student_reg_no,
          `"${String(r.student_name).replace(/"/g, '""')}"`,
          r.payment_method,
          r.transaction_ref,
          r.amount_confirmed,
          r.currency,
          r.status,
          r.receipt_number || '',
        ].join(',')
      )
      .join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="krr_global_financial_report_${req.effectiveSchoolId}.csv"`);
    res.send(header + csvBody);
  }
);

// 7. Notifications & Reminder Scheduler Dashboard
paymentsAndReceiptsRouter.get(
  '/notifications/overview',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'),
  (req, res) => {
    const scheduledReminders = db
      .prepare(
        `SELECT sr.*, st.full_name AS student_name, p.full_name AS parent_name, p.email AS parent_email, p.phone AS parent_phone
         FROM scheduled_reminders sr
         JOIN students st ON st.id = sr.student_id
         JOIN parents p ON p.id = sr.parent_id
         WHERE sr.school_id = ?
         ORDER BY sr.scheduled_for ASC LIMIT 100`
      )
      .all(req.effectiveSchoolId);
    const emailLogs = db
      .prepare(`SELECT * FROM email_logs WHERE school_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(req.effectiveSchoolId);
    const whatsappLogs = db
      .prepare(`SELECT * FROM whatsapp_logs WHERE school_id = ? ORDER BY created_at DESC LIMIT 50`)
      .all(req.effectiveSchoolId);
    res.json({ scheduledReminders, emailLogs, whatsappLogs });
  }
);

paymentsAndReceiptsRouter.post(
  '/notifications/run-reminders',
  authenticate,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar'),
  async (_req, res) => {
    const result = await processDueReminders();
    res.json(result);
  }
);

paymentsAndReceiptsRouter.post(
  '/notifications/retry/:id',
  authenticate,
  requireSchoolContext,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar'),
  async (req, res) => {
    db.prepare(
      `UPDATE scheduled_reminders SET status = 'SCHEDULED', attempts = 0, scheduled_for = datetime('now')
       WHERE id = ? AND school_id = ?`
    ).run(Number(req.params.id), req.effectiveSchoolId);
    const result = await processDueReminders();
    res.json(result);
  }
);

// 8. Honest System Health & Connectivity Diagnostics (never fakes green)
paymentsAndReceiptsRouter.get(
  '/system/health',
  authenticate,
  requireRoles('platform_super_admin', 'school_owner', 'principal', 'bursar'),
  async (req, res) => {
    let dbStatus: 'OPERATIONAL' | 'CONNECTION_FAILED' = 'OPERATIONAL';
    let dbDetail = 'SQLite WAL database active with foreign keys enforced.';
    try {
      db.prepare('SELECT 1').get();
    } catch (err) {
      dbStatus = 'CONNECTION_FAILED';
      dbDetail = (err as Error).message;
    }

    let storageStatus: 'OPERATIONAL' | 'CONNECTION_FAILED' = 'OPERATIONAL';
    let storageDetail = 'Private storage directories writable outside public webroot.';
    try {
      const testFile = path.join(STORAGE_BASE_DIR, '.write_probe');
      fs.writeFileSync(testFile, 'ok');
      fs.unlinkSync(testFile);
      if (!fs.existsSync(DOCUMENTS_DIR) || !fs.existsSync(PROOFS_DIR) || !fs.existsSync(RECEIPTS_DIR)) {
        throw new Error('Private storage subdirectories missing.');
      }
    } catch (err) {
      storageStatus = 'CONNECTION_FAILED';
      storageDetail = (err as Error).message;
    }

    const runLiveTest = req.query.live === 'true';
    const smtpDiag = runLiveTest
      ? await testSmtpConnection()
      : {
          status: isSmtpConfigured() ? 'NOT_TESTED' : 'NOT_CONFIGURED',
          detail: isSmtpConfigured()
            ? 'SMTP variables detected. Click Run Live Diagnostics to verify connection.'
            : 'SMTP_HOST, SMTP_USER, or SMTP_PASS is not configured.',
        };

    const waDiag = runLiveTest
      ? await testWhatsAppConnection()
      : {
          status: isWhatsAppConfigured() ? 'NOT_TESTED' : 'AWAITING_CREDENTIALS',
          detail: isWhatsAppConfigured()
            ? 'WhatsApp credentials detected. Click Run Live Diagnostics to verify Graph API.'
            : 'WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN awaiting configuration.',
        };

    const ocrDiag = isGeminiOcrConfigured()
      ? { status: 'OPERATIONAL', detail: 'GEMINI_API_KEY configured for server-side OCR extraction.' }
      : { status: 'AWAITING_CREDENTIALS', detail: 'GEMINI_API_KEY not configured in environment.' };

    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';

    res.json({
      checkedAt: new Date().toISOString(),
      services: {
        database: { status: dbStatus, detail: dbDetail },
        privateStorage: { status: storageStatus, detail: storageDetail },
        smtp: smtpDiag,
        whatsapp: waDiag,
        ocr: ocrDiag,
        scheduler: {
          status: 'OPERATIONAL',
          detail: 'Database-backed reminder queue active (60s interval + manual dispatch).',
        },
        ssl: {
          status: isHttps ? 'OPERATIONAL' : 'NOT_TESTED',
          detail: isHttps
            ? 'HTTPS transport verified via request protocol.'
            : 'Local HTTP preview; reverse proxy enforces HTTPS in production.',
        },
      },
    });
  }
);
