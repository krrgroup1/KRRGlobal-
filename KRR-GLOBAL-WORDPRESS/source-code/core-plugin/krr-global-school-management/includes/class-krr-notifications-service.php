<?php
declare(strict_types=1);

namespace KrrGlobalWp;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Email (wp_mail), optional WhatsApp Business Cloud API, and automated payment reminder scheduler.
 */
final class NotificationsService
{
    public static function init(): void
    {
        add_action('krr_global_hourly_reminders', [self::class, 'process_due_reminders']);
    }

    public static function send_email(int $schoolId, string $to, string $subject, string $body): bool
    {
        $cleanTo = sanitize_email($to);
        if ($cleanTo === '') {
            return false;
        }
        $sent = (bool) wp_mail($cleanTo, sanitize_text_field($subject), wp_kses_post($body), ['Content-Type: text/html; charset=UTF-8']);
        self::log_delivery($schoolId, 'EMAIL', $cleanTo, $subject, $sent ? 'SENT' : 'FAILED', $sent ? 'Dispatched via wp_mail' : 'wp_mail returned false (check SMTP configuration)');
        return $sent;
    }

    public static function send_whatsapp(int $schoolId, string $toPhone, string $message): bool
    {
        $token = defined('KRR_WHATSAPP_TOKEN') ? (string) KRR_WHATSAPP_TOKEN : (string) get_option('krr_global_whatsapp_token', '');
        $phoneId = defined('KRR_WHATSAPP_PHONE_ID') ? (string) KRR_WHATSAPP_PHONE_ID : (string) get_option('krr_global_whatsapp_phone_id', '');
        $cleanPhone = preg_replace('/[^0-9]/', '', $toPhone) ?: '';

        if ($token === '' || $phoneId === '' || $cleanPhone === '') {
            self::log_delivery($schoolId, 'WHATSAPP', $toPhone, 'WhatsApp Alert', 'SKIPPED_UNCONFIGURED', 'WhatsApp Cloud API credentials not configured');
            return false;
        }

        $resp = wp_remote_post("https://graph.facebook.com/v19.0/{$phoneId}/messages", [
            'timeout' => 12,
            'headers' => [
                'Authorization' => 'Bearer ' . $token,
                'Content-Type' => 'application/json',
            ],
            'body' => wp_json_encode([
                'messaging_product' => 'whatsapp',
                'to' => $cleanPhone,
                'type' => 'text',
                'text' => ['body' => sanitize_text_field($message)],
            ]),
        ]);

        if (is_wp_error($resp)) {
            self::log_delivery($schoolId, 'WHATSAPP', $cleanPhone, 'WhatsApp Alert', 'FAILED', $resp->get_error_message());
            return false;
        }
        $code = (int) wp_remote_retrieve_response_code($resp);
        $ok = $code >= 200 && $code < 300;
        self::log_delivery($schoolId, 'WHATSAPP', $cleanPhone, 'WhatsApp Alert', $ok ? 'SENT' : 'FAILED', 'HTTP ' . $code);
        return $ok;
    }

    public static function schedule_reminder(int $schoolId, int $studentId, string $channel, string $recipient, string $subject, string $message, string $scheduledFor): int
    {
        global $wpdb;
        $wpdb->insert($wpdb->prefix . 'krr_scheduled_reminders', [
            'school_id' => $schoolId,
            'student_id' => $studentId,
            'channel' => strtoupper($channel) === 'WHATSAPP' ? 'WHATSAPP' : 'EMAIL',
            'recipient' => sanitize_text_field($recipient),
            'subject' => sanitize_text_field($subject),
            'message' => sanitize_textarea_field($message),
            'scheduled_for' => sanitize_text_field($scheduledFor),
            'status' => 'SCHEDULED',
        ]);
        return (int) $wpdb->insert_id;
    }

    public static function process_due_reminders(): int
    {
        global $wpdb;
        $now = current_time('mysql', true);
        $due = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT * FROM {$wpdb->prefix}krr_scheduled_reminders WHERE status = 'SCHEDULED' AND scheduled_for <= %s ORDER BY id ASC LIMIT 50",
                $now
            ),
            ARRAY_A
        ) ?: [];

        $processed = 0;
        foreach ($due as $rem) {
            $ok = $rem['channel'] === 'WHATSAPP'
                ? self::send_whatsapp((int) $rem['school_id'], (string) $rem['recipient'], (string) $rem['message'])
                : self::send_email((int) $rem['school_id'], (string) $rem['recipient'], (string) $rem['subject'], nl2br(esc_html((string) $rem['message'])));

            $wpdb->update($wpdb->prefix . 'krr_scheduled_reminders', [
                'status' => $ok ? 'SENT' : 'FAILED',
                'sent_at' => current_time('mysql', true),
            ], ['id' => (int) $rem['id']]);
            $processed++;
        }
        return $processed;
    }

    private static function log_delivery(int $schoolId, string $channel, string $recipient, string $subject, string $status, string $detail): void
    {
        global $wpdb;
        $wpdb->insert($wpdb->prefix . 'krr_notification_logs', [
            'school_id' => $schoolId,
            'channel' => $channel,
            'recipient' => substr($recipient, 0, 160),
            'subject' => substr($subject, 0, 180),
            'status' => $status,
            'detail' => substr($detail, 0, 255),
        ]);
    }
}
