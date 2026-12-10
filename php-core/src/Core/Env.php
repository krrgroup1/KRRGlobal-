<?php
declare(strict_types=1);

namespace KrrGlobal\Core;

/**
 * Lightweight environment file loader for PHP hosting targets
 * (supports cPanel, InfinityFree, VPS, and Docker without overriding real server env vars).
 */
final class Env
{
    public static function load(string $envFile): void
    {
        if (!is_file($envFile) || !is_readable($envFile)) {
            return;
        }
        $lines = file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if ($lines === false) {
            return;
        }
        foreach ($lines as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || str_starts_with($trimmed, '#') || !str_contains($trimmed, '=')) {
                continue;
            }
            [$name, $value] = explode('=', $trimmed, 2);
            $key = trim($name);
            if ($key === '') {
                continue;
            }
            $val = trim($value);
            if (
                (str_starts_with($val, '"') && str_ends_with($val, '"')) ||
                (str_starts_with($val, "'") && str_ends_with($val, "'"))
            ) {
                $val = substr($val, 1, -1);
            }
            if (getenv($key) === false && !array_key_exists($key, $_ENV)) {
                putenv($key . '=' . $val);
                $_ENV[$key] = $val;
            }
        }
    }

    public static function get(string $key, string $default = ''): string
    {
        $val = $_ENV[$key] ?? getenv($key);
        return ($val === false || $val === null) ? $default : (string) $val;
    }
}
