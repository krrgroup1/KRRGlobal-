<?php
declare(strict_types=1);

namespace KrrGlobalWp;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Authenticated HTTP Bridge client for Connected Bridge Mode (`data_mode === 'bridge'`).
 * Preserves an existing KRR GLOBAL backend (Node.js/SQLite or PHP/MySQL) as the single source of truth.
 */
final class BridgeClient
{
    public static function is_bridge_mode(): bool
    {
        return get_option('krr_global_data_mode', 'wordpress_native') === 'bridge';
    }

    public static function get_base_url(): string
    {
        return untrailingslashit((string) get_option('krr_global_bridge_url', ''));
    }

    public static function request(string $method, string $path, array $body = [], ?string $bearerToken = null): array
    {
        $base = self::get_base_url();
        if ($base === '') {
            return ['ok' => false, 'status' => 500, 'error' => 'KRR GLOBAL Bridge URL is not configured.'];
        }

        $url = $base . '/' . ltrim($path, '/');
        $headers = ['Accept' => 'application/json'];
        if ($bearerToken !== null && $bearerToken !== '') {
            $headers['Authorization'] = 'Bearer ' . $bearerToken;
        }

        $args = [
            'method' => strtoupper($method),
            'timeout' => 15,
            'headers' => $headers,
        ];
        if (!empty($body) && in_array(strtoupper($method), ['POST', 'PUT', 'PATCH'], true)) {
            $headers['Content-Type'] = 'application/json';
            $args['headers'] = $headers;
            $args['body'] = wp_json_encode($body);
        }

        $resp = wp_remote_request($url, $args);
        if (is_wp_error($resp)) {
            return ['ok' => false, 'status' => 502, 'error' => $resp->get_error_message()];
        }

        $code = (int) wp_remote_retrieve_response_code($resp);
        $raw = (string) wp_remote_retrieve_body($resp);
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            $decoded = ['raw' => $raw];
        }

        return [
            'ok' => $code >= 200 && $code < 300,
            'status' => $code,
            'data' => $decoded,
            'error' => isset($decoded['error']) ? (string) $decoded['error'] : ($code >= 400 ? 'Upstream error' : ''),
        ];
    }

    public static function health_check(): array
    {
        return self::request('GET', '/api/health');
    }

    public static function verify_document(string $code): array
    {
        $clean = strtoupper(trim($code));
        if (!preg_match('/^[A-Z0-9\-]{4,64}$/', $clean)) {
            return ['ok' => false, 'status' => 400, 'error' => 'Invalid verification code format.'];
        }
        $endpoint = str_starts_with($clean, 'KRR-RC-')
            ? '/api/public/verify-report-card/' . rawurlencode($clean)
            : '/api/public/verify-receipt/' . rawurlencode($clean);
        return self::request('GET', $endpoint);
    }

    public static function fetch_public_portal(): array
    {
        return self::request('GET', '/api/public/saas-portal');
    }

    public static function fetch_public_schools(): array
    {
        return self::request('GET', '/api/public/schools');
    }

    public static function fetch_school_profile(string $slug): array
    {
        return self::request('GET', '/api/public/schools/' . rawurlencode(sanitize_title($slug)));
    }
}
