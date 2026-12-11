import nodemailer from 'nodemailer';
import { db } from '../db.ts';
import { escapeHtml } from '../security.ts';

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim());
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() && process.env.WHATSAPP_ACCESS_TOKEN?.trim());
}

function createTransporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

export async function testSmtpConnection(): Promise<{
  status: 'OPERATIONAL' | 'NOT_CONFIGURED' | 'CONNECTION_FAILED';
  detail: string;
}> {
  if (!isSmtpConfigured()) {
    return { status: 'NOT_CONFIGURED', detail: 'SMTP_HOST, SMTP_USER, or SMTP_PASS is not configured.' };
  }
  try {
    const transporter = createTransporter();
    await transporter.verify();
    return { status: 'OPERATIONAL', detail: `Connected to ${process.env.SMTP_HOST}` };
  } catch (err) {
    return { status: 'CONNECTION_FAILED', detail: (err as Error).message };
  }
}

export async function testWhatsAppConnection(): Promise<{
  status: 'OPERATIONAL' | 'AWAITING_CREDENTIALS' | 'CONNECTION_FAILED';
  detail: string;
}> {
  if (!isWhatsAppConfigured()) {
    return {
      status: 'AWAITING_CREDENTIALS',
      detail: 'WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN is awaiting configuration.',
    };
  }
  try {
    const ver = process.env.WHATSAPP_API_VERSION || 'v20.0';
    const resp = await fetch(
      `https://graph.facebook.com/${ver}/${process.env.WHATSAPP_PHONE_NUMBER_ID}`,
      {
        headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` },
      }
    );
    if (!resp.ok) {
      const txt = await resp.text();
      return { status: 'CONNECTION_FAILED', detail: `HTTP ${resp.status}: ${txt.slice(0, 160)}` };
    }
    return { status: 'OPERATIONAL', detail: 'WhatsApp Business Cloud API phone number verified.' };
  } catch (err) {
    return { status: 'CONNECTION_FAILED', detail: (err as Error).message };
  }
}

export async function sendEmailNotification(params: {
  schoolId: number | null;
  to: string;
  subject: string;
  html: string;
  category: string;
}): Promise<{ sent: boolean; status: string; detail: string }> {
  if (!isSmtpConfigured()) {
    db.prepare(
      `INSERT INTO email_logs (school_id, recipient_email, subject, category, status, provider_response)
       VALUES (?, ?, ?, ?, 'QUEUED_NO_SMTP', 'SMTP credentials not configured in server environment.')`
    ).run(params.schoolId, params.to, params.subject, params.category);

    return {
      sent: false,
      status: 'QUEUED_NO_SMTP',
      detail: 'SMTP credentials not configured.',
    };
  }

  try {
    const transporter = createTransporter();
    const info = await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: params.to,
      subject: params.subject,
      html: params.html,
    });
    db.prepare(
      `INSERT INTO email_logs (school_id, recipient_email, subject, category, status, provider_response)
       VALUES (?, ?, ?, ?, 'SENT', ?)`
    ).run(params.schoolId, params.to, params.subject, params.category, info.messageId || 'Accepted');
    return { sent: true, status: 'SENT', detail: info.messageId || 'Sent' };
  } catch (err) {
    const msg = (err as Error).message;
    db.prepare(
      `INSERT INTO email_logs (school_id, recipient_email, subject, category, status, provider_response)
       VALUES (?, ?, ?, ?, 'FAILED', ?)`
    ).run(params.schoolId, params.to, params.subject, params.category, msg);
    return { sent: false, status: 'FAILED', detail: msg };
  }
}

export async function sendWhatsAppNotification(params: {
  schoolId: number | null;
  toPhone: string;
  templateName: string;
  bodyText: string;
  category: string;
}): Promise<{ sent: boolean; status: string; detail: string }> {
  const cleanPhone = params.toPhone.replace(/[^\d+]/g, '');
  if (!cleanPhone) {
    return { sent: false, status: 'FAILED', detail: 'No valid WhatsApp telephone number.' };
  }
  if (!isWhatsAppConfigured()) {
    db.prepare(
      `INSERT INTO whatsapp_logs (school_id, recipient_phone, template_name, category, status, provider_response)
       VALUES (?, ?, ?, ?, 'QUEUED_NO_WHATSAPP', 'WhatsApp Cloud API credentials awaiting configuration.')`
    ).run(params.schoolId, cleanPhone, params.templateName, params.category);

    return {
      sent: false,
      status: 'QUEUED_NO_WHATSAPP',
      detail: 'WhatsApp credentials awaiting configuration.',
    };
  }

  try {
    const ver = process.env.WHATSAPP_API_VERSION || 'v20.0';
    const resp = await fetch(
      `https://graph.facebook.com/${ver}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: cleanPhone.replace(/^\+/, ''),
          type: 'text',
          text: { body: params.bodyText },
        }),
      }
    );
    const jsonText = await resp.text();
    if (!resp.ok) {
      db.prepare(
        `INSERT INTO whatsapp_logs (school_id, recipient_phone, template_name, category, status, provider_response)
         VALUES (?, ?, ?, ?, 'FAILED', ?)`
      ).run(params.schoolId, cleanPhone, params.templateName, params.category, jsonText.slice(0, 400));
      return { sent: false, status: 'FAILED', detail: jsonText.slice(0, 160) };
    }
    db.prepare(
      `INSERT INTO whatsapp_logs (school_id, recipient_phone, template_name, category, status, provider_response)
       VALUES (?, ?, ?, ?, 'SENT', ?)`
    ).run(params.schoolId, cleanPhone, params.templateName, params.category, jsonText.slice(0, 400));
    return { sent: true, status: 'SENT', detail: 'Delivered to WhatsApp Cloud API' };
  } catch (err) {
    const msg = (err as Error).message;
    db.prepare(
      `INSERT INTO whatsapp_logs (school_id, recipient_phone, template_name, category, status, provider_response)
       VALUES (?, ?, ?, ?, 'FAILED', ?)`
    ).run(params.schoolId, cleanPhone, params.templateName, params.category, msg);
    return { sent: false, status: 'FAILED', detail: msg };
  }
}

export function scheduleInstallmentReminders(params: {
  schoolId: number;
  planId: number;
  studentId: number;
  parentId: number;
  reminderOffsetsDays?: number[];
}): void {
  const offsets = params.reminderOffsetsDays ?? [30, 14, 7, 3, 1, 0, -1, -7];
  const schedules = db
    .prepare(`SELECT id, due_date, status FROM installment_schedules WHERE plan_id = ? AND school_id = ?`)
    .all(params.planId, params.schoolId) as Array<{ id: number; due_date: string; status: string }>;

  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO scheduled_reminders (
      school_id, installment_schedule_id, student_id, parent_id, channel, trigger_type, scheduled_for, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SCHEDULED')`
  );

  for (const sched of schedules) {
    if (sched.status === 'PAID' || sched.status === 'WAIVED') continue;
    const dueMs = new Date(`${sched.due_date}T08:00:00Z`).getTime();
    if (Number.isNaN(dueMs)) continue;

    for (const daysBefore of offsets) {
      const targetIso = new Date(dueMs - daysBefore * 24 * 60 * 60 * 1000).toISOString();
      const triggerType =
        daysBefore > 0
          ? `BEFORE_${daysBefore}_DAYS`
          : daysBefore === 0
            ? 'DUE_TODAY'
            : `OVERDUE_${Math.abs(daysBefore)}_DAYS`;

      insertStmt.run(
        params.schoolId,
        sched.id,
        params.studentId,
        params.parentId,
        'EMAIL',
        triggerType,
        targetIso
      );
      insertStmt.run(
        params.schoolId,
        sched.id,
        params.studentId,
        params.parentId,
        'WHATSAPP',
        triggerType,
        targetIso
      );
    }
  }
}

export function cancelRemindersForSchedule(installmentScheduleId: number): void {
  db.prepare(
    `UPDATE scheduled_reminders
     SET status = 'CANCELLED'
     WHERE installment_schedule_id = ? AND status IN ('SCHEDULED', 'AWAITING_CREDENTIALS')`
  ).run(installmentScheduleId);
}

export async function processDueReminders(): Promise<{ processed: number; sent: number; cancelled: number }> {
  const dueRows = db
    .prepare(
      `SELECT sr.*,
              isc.amount_due, isc.amount_paid, isc.due_date, isc.status AS sched_status,
              st.full_name AS student_name, st.student_reg_no,
              p.full_name AS parent_name, p.email AS parent_email, p.phone AS parent_phone,
              p.whatsapp_number, p.email_opt_in, p.whatsapp_opt_in,
              sc.name AS school_name, sc.currency, sc.email AS school_email, sc.phone AS school_phone
       FROM scheduled_reminders sr
       JOIN installment_schedules isc ON isc.id = sr.installment_schedule_id
       JOIN students st ON st.id = sr.student_id
       JOIN parents p ON p.id = sr.parent_id
       JOIN schools sc ON sc.id = sr.school_id
       WHERE sr.status = 'SCHEDULED' AND sr.scheduled_for <= datetime('now') AND sr.attempts < 3
       LIMIT 50`
    )
    .all() as Array<{
    id: number;
    school_id: number;
    installment_schedule_id: number;
    channel: 'EMAIL' | 'WHATSAPP';
    trigger_type: string;
    attempts: number;
    amount_due: number;
    amount_paid: number;
    due_date: string;
    sched_status: string;
    student_name: string;
    student_reg_no: string;
    parent_name: string;
    parent_email: string;
    parent_phone: string;
    whatsapp_number: string;
    email_opt_in: number;
    whatsapp_opt_in: number;
    school_name: string;
    currency: string;
    school_email: string;
    school_phone: string;
  }>;

  let processed = 0;
  let sent = 0;
  let cancelled = 0;

  for (const row of dueRows) {
    processed++;
    const remaining = Math.max(0, row.amount_due - row.amount_paid);
    if (row.sched_status === 'PAID' || row.sched_status === 'WAIVED' || remaining <= 0) {
      db.prepare(`UPDATE scheduled_reminders SET status = 'CANCELLED' WHERE id = ?`).run(row.id);
      cancelled++;
      continue;
    }

    const portalLink = process.env.APP_URL || '';

    if (row.channel === 'EMAIL') {
      if (!row.email_opt_in) {
        db.prepare(`UPDATE scheduled_reminders SET status = 'CANCELLED', last_error = 'Parent opted out of email reminders' WHERE id = ?`).run(row.id);
        cancelled++;
        continue;
      }
      const res = await sendEmailNotification({
        schoolId: row.school_id,
        to: row.parent_email,
        subject: `[${row.school_name}] School Fee Installment Reminder – ${row.student_name}`,
        category: `INSTALLMENT_${row.trigger_type}`,
        html: `
          <p>Dear ${escapeHtml(row.parent_name)},</p>
          <p>This is a scheduled reminder from <strong>${escapeHtml(row.school_name)}</strong> regarding upcoming tuition for <strong>${escapeHtml(row.student_name)}</strong> (${escapeHtml(row.student_reg_no)}).</p>
          <ul>
            <li><strong>Installment Amount Due:</strong> ${escapeHtml(remaining.toLocaleString())} ${escapeHtml(row.currency)}</li>
            <li><strong>Payment Deadline:</strong> ${escapeHtml(row.due_date)}</li>
            <li><strong>Accepted Local Methods:</strong> MTN Mobile Money / Orange Money (configured in your school portal)</li>
          </ul>
          <p>Please sign in to your KRR GLOBAL parent portal ${portalLink ? `(${escapeHtml(portalLink)}) ` : ''}to view payment instructions and upload your Mobile Money proof.</p>
          <p>School Contact: ${escapeHtml(row.school_phone)} · ${escapeHtml(row.school_email)}</p>
        `,
      });
      if (res.sent) {
        db.prepare(`UPDATE scheduled_reminders SET status = 'SENT', sent_at = datetime('now'), attempts = attempts + 1 WHERE id = ?`).run(row.id);
        sent++;
      } else {
        const nextStatus = res.status === 'QUEUED_NO_SMTP' ? 'AWAITING_CREDENTIALS' : row.attempts + 1 >= 3 ? 'FAILED' : 'SCHEDULED';
        db.prepare(`UPDATE scheduled_reminders SET status = ?, attempts = attempts + 1, last_error = ? WHERE id = ?`).run(nextStatus, res.detail, row.id);
      }
    } else {
      if (!row.whatsapp_opt_in) {
        db.prepare(`UPDATE scheduled_reminders SET status = 'CANCELLED', last_error = 'Parent opted out of WhatsApp reminders' WHERE id = ?`).run(row.id);
        cancelled++;
        continue;
      }
      const targetPhone = row.whatsapp_number || row.parent_phone;
      const res = await sendWhatsAppNotification({
        schoolId: row.school_id,
        toPhone: targetPhone,
        templateName: 'installment_payment_reminder',
        category: `INSTALLMENT_${row.trigger_type}`,
        bodyText: `${row.school_name}: Reminder for ${row.student_name}. Installment of ${remaining.toLocaleString()} ${row.currency} is due on ${row.due_date}. Pay via school MTN MoMo or Orange Money and upload proof in KRR GLOBAL. Contact: ${row.school_phone}.`,
      });
      if (res.sent) {
        db.prepare(`UPDATE scheduled_reminders SET status = 'SENT', sent_at = datetime('now'), attempts = attempts + 1 WHERE id = ?`).run(row.id);
        sent++;
      } else {
        const nextStatus = res.status === 'QUEUED_NO_WHATSAPP' ? 'AWAITING_CREDENTIALS' : row.attempts + 1 >= 3 ? 'FAILED' : 'SCHEDULED';
        db.prepare(`UPDATE scheduled_reminders SET status = ?, attempts = attempts + 1, last_error = ? WHERE id = ?`).run(nextStatus, res.detail, row.id);
      }
    }
  }

  return { processed, sent, cancelled };
}
