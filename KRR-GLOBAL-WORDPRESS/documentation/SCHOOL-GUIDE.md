# KRR GLOBAL School Administrator, Bursar, Teacher, Student & Parent Guide

## 1. School Administrators
- Configure your school's official MTN Mobile Money and Orange Money receiving numbers in **KRR GLOBAL -> School & Bursar**.
- Review incoming online admission applications (`[krr_admissions_apply]`) and click **Approve & Enroll** to generate an official student registration number (`STD-{school}-{year}-{seq}`), link the parent, and assign fee invoices.
- Export student and confirmed receipt records to CSV at any time.

## 2. Bursars & Accountants (Manual Payment Verification)
- Card payments and automatic MoMo deduction gateways are intentionally excluded.
- Parents pay externally to the school's displayed MoMo/Orange Money number and submit proof + `transaction_ref`.
- Pending submissions do **not** reduce balances or count as confirmed revenue.
- Confirming a submission inside **School & Bursar** verifies no duplicate `transaction_ref` exists, updates the invoice inside a database transaction, records an immutable credit in `krr_financial_ledger`, and issues an official receipt (`RCP-...`, verification code `KRRV-...`).
- Refunds or reversals create traceable `DEBIT_REVERSAL` entries and never delete historical records.

## 3. Teachers
- Signed-in teachers use `[krr_teacher_portal]` (or WP Admin) to enter Continuous Assessment (CA), Practical, and Exam marks per student and subject.
- Draft and Submitted marks remain editable until approved/published by School Admin.

## 4. Students & Parents
- Access `[krr_student_portal]` or `[krr_parent_portal]` to view enrolled classes, outstanding fee balances, payment history, and printable A4 receipts (`?krr_print_receipt={id}`).
- Anyone can verify a receipt (`KRRV-...`) or report card (`KRR-RC-...`) at `[krr_receipt_verify]` / `[krr_report_card_verify]`.
