<?php
declare(strict_types=1);

namespace KrrGlobal\Core;

use PDO;

final class Auth
{
    public static function hashPassword(string $plain): string
    {
        return password_hash($plain, PASSWORD_ARGON2ID) ?: password_hash($plain, PASSWORD_BCRYPT);
    }

    public static function verifyPassword(string $plain, string $hash): bool
    {
        return password_verify($plain, $hash);
    }

    public static function startSecureSession(bool $isHttps): void
    {
        if (session_status() === PHP_SESSION_NONE) {
            session_set_cookie_params([
                'lifetime' => 0,
                'path' => '/',
                'secure' => $isHttps,
                'httponly' => true,
                'samesite' => 'Strict',
            ]);
            session_start();
        }
    }

    public static function csrfToken(): string
    {
        if (empty($_SESSION['krr_csrf_token'])) {
            $_SESSION['krr_csrf_token'] = bin2hex(random_bytes(32));
        }
        return $_SESSION['krr_csrf_token'];
    }

    public static function verifyCsrf(string $token): bool
    {
        return !empty($_SESSION['krr_csrf_token']) && hash_equals($_SESSION['krr_csrf_token'], $token);
    }

    public static function requireRole(array $user, array $allowedRoles): void
    {
        if (!in_array($user['role'] ?? '', $allowedRoles, true)) {
            http_response_code(403);
            header('Content-Type: application/json');
            echo json_encode(['error' => 'Insufficient permissions for this action.']);
            exit;
        }
    }

    public static function enforceTenantScope(array $user, int $requestedSchoolId): int
    {
        if (($user['role'] ?? '') === 'platform_super_admin') {
            return $requestedSchoolId;
        }
        if ((int) ($user['school_id'] ?? 0) !== $requestedSchoolId) {
            http_response_code(403);
            header('Content-Type: application/json');
            echo json_encode(['error' => 'Cross-tenant access denied.']);
            exit;
        }
        return (int) $user['school_id'];
    }
}
