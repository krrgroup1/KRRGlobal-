<?php
declare(strict_types=1);

namespace KrrGlobalWp;

if (!defined('ABSPATH')) {
    exit;
}

final class Security
{
    private const DEFAULT_SUPER_ADMIN_ALLOWLIST = [
        'kreboy603@gmail.com',
        'archinova360@gmail.com',
        'madeccco@gmail.com',
    ];

    public static function init(): void
    {
        add_filter('check_password', [self::class, 'verify_legacy_scrypt_compat'], 10, 4);
        add_action('wp_ajax_krr_download_private_file', [self::class, 'handle_private_download']);
    }

    public static function get_allowed_super_admin_emails(): array
    {
        if (defined('KRR_SUPER_ADMIN_ALLOWLIST') && is_string(KRR_SUPER_ADMIN_ALLOWLIST) && trim(KRR_SUPER_ADMIN_ALLOWLIST) !== '') {
            $parsed = array_filter(array_map(static fn (string $e): string => strtolower(trim($e)), explode(',', KRR_SUPER_ADMIN_ALLOWLIST)));
            if (!empty($parsed)) {
                return array_values($parsed);
            }
        }
        return self::DEFAULT_SUPER_ADMIN_ALLOWLIST;
    }

    public static function is_allowed_super_admin_email(string $email): bool
    {
        return in_array(strtolower(trim($email)), self::get_allowed_super_admin_emails(), true);
    }

    public static function is_authorized_super_admin(?int $userId = null): bool
    {
        $uid = $userId ?? get_current_user_id();
        if ($uid <= 0) {
            return false;
        }
        $user = get_userdata($uid);
        if (!$user) {
            return false;
        }
        if (!self::is_allowed_super_admin_email((string) $user->user_email)) {
            return false;
        }
        return user_can($uid, 'krr_manage_platform') || user_can($uid, 'manage_options');
    }

    /**
     * Compatibility filter allowing imported KRR GLOBAL Node/SQLite scrypt hashes (`salt:hex`)
     * to authenticate natively via WordPress login without resetting existing users' passwords.
     */
    public static function verify_legacy_scrypt_compat(bool $check, string $password, string $hash, $userId): bool
    {
        if ($check) {
            return true;
        }
        $uid = (int) $userId;
        if ($uid <= 0) {
            return false;
        }
        global $wpdb;
        $legacyHash = (string) $wpdb->get_var(
            $wpdb->prepare(
                "SELECT legacy_password_hash FROM {$wpdb->prefix}krr_school_memberships WHERE wp_user_id = %d AND legacy_password_hash != '' LIMIT 1",
                $uid
            )
        );
        if ($legacyHash === '' || !str_contains($legacyHash, ':')) {
            return false;
        }
        [$salt, $keyHex] = explode(':', $legacyHash, 2);
        if ($salt === '' || $keyHex === '' || !function_exists('sodium_crypto_pwhash_scryptsalsa208sha256')) {
            return false;
        }
        if (function_exists('hash_scrypt')) {
            $derived = hash_scrypt($password, $salt, 16384, 8, 1, 64);
            return is_string($derived) && hash_equals(strtolower($keyHex), strtolower(bin2hex($derived)));
        }
        return false;
    }

    /**
     * Strictly resolves authorized school tenant scope from database memberships.
     * Prevents cross-school tampering via URL/query parameters.
     */
    public static function resolve_school_scope(int $userId, int $requestedSchoolId = 0): ?array
    {
        if ($userId <= 0) {
            return null;
        }
        global $wpdb;
        $table = $wpdb->prefix . 'krr_school_memberships';

        if (self::is_authorized_super_admin($userId)) {
            if ($requestedSchoolId > 0) {
                return ['school_id' => $requestedSchoolId, 'school_role' => 'platform_super_admin'];
            }
            $firstSchool = (int) $wpdb->get_var("SELECT id FROM {$wpdb->prefix}krr_schools WHERE is_active = 1 ORDER BY id ASC LIMIT 1");
            return ['school_id' => $firstSchool, 'school_role' => 'platform_super_admin'];
        }

        if ($requestedSchoolId > 0) {
            $row = $wpdb->get_row(
                $wpdb->prepare(
                    "SELECT school_id, school_role FROM {$table} WHERE wp_user_id = %d AND school_id = %d AND is_active = 1 LIMIT 1",
                    $userId,
                    $requestedSchoolId
                ),
                ARRAY_A
            );
            return $row ? ['school_id' => (int) $row['school_id'], 'school_role' => (string) $row['school_role']] : null;
        }

        $row = $wpdb->get_row(
            $wpdb->prepare(
                "SELECT school_id, school_role FROM {$table} WHERE wp_user_id = %d AND is_active = 1 ORDER BY id ASC LIMIT 1",
                $userId
            ),
            ARRAY_A
        );
        return $row ? ['school_id' => (int) $row['school_id'], 'school_role' => (string) $row['school_role']] : null;
    }

    public static function store_private_upload(array $file, string $bucket, int $maxBytes = 5242880): array
    {
        if (empty($file['tmp_name']) || !is_uploaded_file((string) $file['tmp_name'])) {
            throw new \RuntimeException('No valid uploaded file received.');
        }
        if ((int) ($file['size'] ?? 0) > $maxBytes) {
            throw new \RuntimeException('Uploaded file exceeds maximum allowed size.');
        }

        $allowed = [
            'image/jpeg' => 'jpg',
            'image/png' => 'png',
            'application/pdf' => 'pdf',
        ];
        $mime = '';
        if (class_exists('\finfo')) {
            $finfo = new \finfo(FILEINFO_MIME_TYPE);
            $mime = (string) $finfo->file((string) $file['tmp_name']);
        } elseif (function_exists('mime_content_type')) {
            $mime = (string) mime_content_type((string) $file['tmp_name']);
        }

        if (!isset($allowed[$mime])) {
            throw new \RuntimeException('Only JPG, PNG, or PDF files are permitted.');
        }

        $base = Installer::ensure_private_storage();
        $safeBucket = preg_replace('/[^a-z_]/', '', $bucket);
        $targetDir = $base . '/' . ($safeBucket !== '' ? $safeBucket : 'documents');
        if (!is_dir($targetDir)) {
            wp_mkdir_p($targetDir);
        }

        $filename = $safeBucket . '_' . bin2hex(random_bytes(16)) . '.' . $allowed[$mime];
        $dest = $targetDir . '/' . $filename;

        // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_move_uploaded_file
        if (!@move_uploaded_file((string) $file['tmp_name'], $dest)) {
            throw new \RuntimeException('Could not move uploaded file into protected storage.');
        }

        return [
            'stored_filename' => $safeBucket . '/' . $filename,
            'mime_type' => $mime,
            'size_bytes' => (int) ($file['size'] ?? 0),
        ];
    }

    public static function handle_private_download(): void
    {
        if (!is_user_logged_in()) {
            wp_die('Authentication required.', 401);
        }
        check_admin_referer('krr_private_file');

        $type = isset($_GET['type']) ? sanitize_key((string) wp_unslash($_GET['type'])) : '';
        $id = isset($_GET['id']) ? absint($_GET['id']) : 0;
        $uid = get_current_user_id();

        global $wpdb;
        $relative = '';
        $schoolId = 0;

        if ($type === 'payment_proof' && $id > 0) {
            $row = $wpdb->get_row(
                $wpdb->prepare("SELECT school_id, parent_wp_user_id, proof_filename FROM {$wpdb->prefix}krr_payment_submissions WHERE id = %d", $id),
                ARRAY_A
            );
            if ($row) {
                $schoolId = (int) $row['school_id'];
                $scope = self::resolve_school_scope($uid, $schoolId);
                $isFinanceStaff = $scope && in_array($scope['school_role'], ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'], true);
                $isOwnerParent = (int) $row['parent_wp_user_id'] === $uid;
                if ($isFinanceStaff || $isOwnerParent) {
                    $relative = (string) $row['proof_filename'];
                }
            }
        } elseif ($type === 'saas_proof' && $id > 0) {
            if (self::is_authorized_super_admin($uid)) {
                $relative = (string) $wpdb->get_var(
                    $wpdb->prepare("SELECT proof_filename FROM {$wpdb->prefix}krr_saas_applications WHERE id = %d", $id)
                );
            }
        }

        if ($relative === '' || str_contains($relative, '..')) {
            wp_die('Forbidden or file not found.', 403);
        }

        $base = realpath(Installer::ensure_private_storage());
        $fullPath = $base ? realpath($base . '/' . ltrim($relative, '/')) : false;
        if (!$base || !$fullPath || !str_starts_with($fullPath, $base) || !is_file($fullPath)) {
            wp_die('File not found.', 404);
        }

        $mime = function_exists('mime_content_type') ? (string) mime_content_type($fullPath) : 'application/octet-stream';
        header('Content-Type: ' . $mime);
        header('X-Content-Type-Options: nosniff');
        header('Content-Disposition: inline; filename="' . basename($fullPath) . '"');
        header('Content-Length: ' . (string) filesize($fullPath));
        readfile($fullPath);
        exit;
    }

    public static function log_audit(?int $schoolId, ?int $actorId, string $entityType, string $entityId, string $action, array $details = []): void
    {
        global $wpdb;
        $ip = isset($_SERVER['REMOTE_ADDR']) ? sanitize_text_field((string) wp_unslash($_SERVER['REMOTE_ADDR'])) : '';
        $wpdb->insert($wpdb->prefix . 'krr_audit_logs', [
            'school_id' => $schoolId,
            'actor_wp_user_id' => $actorId,
            'entity_type' => substr(sanitize_key($entityType), 0, 64),
            'entity_id' => substr(sanitize_text_field($entityId), 0, 64),
            'action' => substr(strtoupper(preg_replace('/[^A-Za-z0-9_]/', '_', $action) ?: 'EVENT'), 0, 96),
            'details_json' => wp_json_encode($details),
            'ip_address' => substr($ip, 0, 64),
        ]);
    }
}
