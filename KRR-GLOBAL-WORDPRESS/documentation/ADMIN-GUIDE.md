# KRR GLOBAL Platform Super Administrator Guide

## Super Admin Access Control
Platform-wide operations under **KRR GLOBAL -> Super Admin Control** are protected by both WordPress capability checks AND a server-side email allowlist:
- `kreboy603@gmail.com`
- `archinova360@gmail.com`
- `madeccco@gmail.com`

Unauthorized WordPress administrators cannot approve tenant applications, suspend schools, or run platform snapshots. You may override the allowlist in `wp-config.php` using `define('KRR_SUPER_ADMIN_ALLOWLIST', 'email1@domain,email2@domain');`.

## Managing School Onboarding Applications
1. Public schools submit applications via `[krr_school_register]` with their chosen subscription plan and MTN MoMo / Orange Money transaction reference.
2. Open **KRR GLOBAL -> Super Admin Control**.
3. Inspect the application details and click **Approve & Activate School**.
4. The system creates a tenant row with a unique URL slug (`/school/{slug}/`), marks the application `APPROVED`, and logs the action in `{$wpdb->prefix}krr_audit_logs`.

## Suspending / Reactivating a School
In **Registered Schools**, click **Suspend** or **Reactivate**. Suspended schools are immediately excluded from public directories and active portal access.

## School Administrator & Bursar Workflows (**KRR GLOBAL -> School & Bursar**)
- **Mobile Money Setup & Verification:** Configure official `MTN_MOMO` and `ORANGE_MONEY` numbers. Review parent proofs (`Inspect Proof`), verify amounts, and click **Confirm & Issue Receipt** inside SQL transactions with duplicate `transaction_ref` rejection.
- **Fee Structures & Installments:** Create fee structures and generate multi-tranche installment schedules across student invoices.
- **Admissions, Marks & Report Cards:** Approve admissions (auto-enrolls student + generates tuition invoices), collect teacher CA/Practical/Exam scores, record attendance, and publish cryptographically hashed report cards (`KRR-RC-...`).
- **CSV Exports & Fee Reminders:** Export students/receipts CSVs and queue or dispatch Email/WhatsApp fee reminders.
