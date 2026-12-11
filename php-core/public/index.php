<?php
declare(strict_types=1);

/**
 * KRR GLOBAL — Portable PHP 8.2+ REST & SPA Front Controller
 * Compatible with cPanel (.htaccess), GoDaddy/Namecheap/Hostinger/Bluehost/DirectAdmin,
 * InfinityFree (open_basedir htdocs/), and Linux VPS (Nginx + PHP-FPM).
 * Never serves private_storage/ directly and honors CORS_ALLOWED_ORIGINS for Netlify/Vercel/WordPress frontends.
 */

$candidateRoots = [
    __DIR__ . '/krr_core',
    dirname(__DIR__),
    __DIR__,
];
$phpCoreRoot = dirname(__DIR__);
foreach ($candidateRoots as $cand) {
    if (is_dir($cand . '/src/Core')) {
        $phpCoreRoot = $cand;
        break;
    }
}

$composerAutoload = $phpCoreRoot . '/vendor/autoload.php';
if (is_file($composerAutoload)) {
    require_once $composerAutoload;
} else {
    // Fallback PSR-4 autoloader for shared hosting without Composer CLI (e.g. InfinityFree / basic cPanel)
    spl_autoload_register(static function (string $class) use ($phpCoreRoot): void {
        $prefix = 'KrrGlobal\\';
        if (!str_starts_with($class, $prefix)) {
            return;
        }
        $relative = substr($class, strlen($prefix));
        $file = $phpCoreRoot . '/src/' . str_replace('\\', '/', $relative) . '.php';
        if (is_file($file)) {
            require_once $file;
        }
    });
}

use KrrGlobal\Core\Database;
use KrrGlobal\Core\Env;

// Load .env from resolved core root or parent project root without overriding host env vars
Env::load($phpCoreRoot . '/.env');
Env::load(dirname($phpCoreRoot) . '/.env');
Env::load(__DIR__ . '/.env');

$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

// Serve built SPA entry point for non-API browser routes when dist/* is co-hosted in public_html/ or htdocs/
if (!str_starts_with($uriPath, '/api/') && $uriPath !== '/api') {
    $spaIndex = __DIR__ . '/index.html';
    if (is_file($spaIndex)) {
        header('Content-Type: text/html; charset=utf-8');
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        readfile($spaIndex);
        exit;
    }
}

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('X-Robots-Tag: noindex, nofollow');

// Strict origin allowlist for decoupled Netlify / Vercel / WordPress frontends (never wildcard *)
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedRaw = Env::get('CORS_ALLOWED_ORIGINS', '');
$allowedOrigins = array_values(array_filter(array_map('trim', explode(',', $allowedRaw))));
if ($origin !== '' && in_array($origin, $allowedOrigins, true)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
    header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Authorization, Content-Type, X-School-Id, X-Requested-With, Accept');
}

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// Helper for extracting Authorization header across Apache/cPanel FastCGI/CGI setups
$extractBearerToken = static function (): string {
    $candidates = [
        $_SERVER['HTTP_AUTHORIZATION'] ?? '',
        $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '',
    ];
    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strcasecmp((string) $k, 'Authorization') === 0) {
                    $candidates[] = (string) $v;
                }
            }
        }
    }
    foreach ($candidates as $raw) {
        if (is_string($raw) && stripos($raw, 'Bearer ') === 0) {
            return trim(substr($raw, 7));
        }
    }
    return '';
};

$dbConfig = [
    'driver' => Env::get('DB_CONNECTION', 'mysql'),
    'host' => Env::get('DB_HOST', '127.0.0.1'),
    'port' => Env::get('DB_PORT', Env::get('DB_CONNECTION', 'mysql') === 'pgsql' ? '5432' : '3306'),
    'database' => Env::get('DB_DATABASE', 'krr_global'),
    'username' => Env::get('DB_USERNAME', ''),
    'password' => Env::get('DB_PASSWORD', ''),
];

if ($method === 'GET' && ($uriPath === '/api/health' || $uriPath === '/api/system/health')) {
    $dbOk = false;
    $dbMessage = 'Not checked';
    $appliedMigrations = 0;
    try {
        $pdo = Database::connect($dbConfig);
        $pdo->query('SELECT 1');
        $dbOk = true;
        $dbMessage = 'PDO connection active (' . $dbConfig['driver'] . ')';
        try {
            $mRow = $pdo->query('SELECT COUNT(*) AS cnt FROM schema_migrations')->fetch();
            $appliedMigrations = (int) ($mRow['cnt'] ?? 0);
        } catch (Throwable) {
            $appliedMigrations = 0;
        }
    } catch (Throwable $e) {
        $dbMessage = 'Database connection failed: ' . $e->getMessage();
    }

    $storageDir = $phpCoreRoot . '/private_storage';
    if (!is_dir($storageDir) && is_dir(dirname(__DIR__) . '/private_storage')) {
        $storageDir = dirname(__DIR__) . '/private_storage';
    }
    $storageWritable = is_dir($storageDir) && is_writable($storageDir);

    http_response_code($dbOk ? 200 : 503);
    echo json_encode([
        'ok' => $dbOk,
        'runtime' => 'php-' . PHP_VERSION,
        'database' => [
            'status' => $dbOk ? 'OPERATIONAL' : 'CONNECTION_FAILED',
            'detail' => $dbMessage,
            'appliedMigrations' => $appliedMigrations,
        ],
        'privateStorage' => ['status' => $storageWritable ? 'OPERATIONAL' : 'NOT_WRITABLE'],
    ]);
    exit;
}

if ($method === 'GET' && preg_match('#^/api/public/verify-receipt/([A-Za-z0-9\-]+)$#', $uriPath, $m)) {
    try {
        $pdo = Database::connect($dbConfig);
        $code = strtoupper(trim($m[1]));
        $stmt = $pdo->prepare(
            'SELECT r.receipt_number, r.verification_code, r.amount, r.currency, r.status, r.issued_at,
                    sc.name AS school_name, st.full_name AS student_name, st.student_reg_no
             FROM official_receipts r
             JOIN schools sc ON sc.id = r.school_id
             JOIN students st ON st.id = r.student_id
             WHERE r.verification_code = ? OR r.receipt_number = ?
             LIMIT 1'
        );
        $stmt->execute([$code, $code]);
        $row = $stmt->fetch();
        if (!$row) {
            http_response_code(404);
            echo json_encode(['verified' => false, 'error' => 'Receipt verification code not found.']);
            exit;
        }
        echo json_encode(['verified' => $row['status'] === 'ISSUED', 'receipt' => $row]);
        exit;
    } catch (Throwable) {
        http_response_code(500);
        echo json_encode(['verified' => false, 'error' => 'Verification lookup failed.']);
        exit;
    }
}

if ($method === 'GET' && preg_match('#^/api/public/verify-report-card/([A-Za-z0-9\-]+)$#', $uriPath, $m)) {
    try {
        $pdo = Database::connect($dbConfig);
        $code = strtoupper(trim($m[1]));
        $stmt = $pdo->prepare(
            'SELECT rcr.verification_code, rcr.term, rcr.weighted_average, rcr.total_coefficient,
                    rcr.subject_count, rcr.snapshot_hash, rcr.document_sha256, rcr.status,
                    rcr.revoked_reason, rcr.issued_at, rcr.school_id,
                    sc.name AS school_name, sc.slug AS school_slug,
                    st.full_name AS student_name, st.student_reg_no
             FROM report_card_records rcr
             JOIN schools sc ON sc.id = rcr.school_id
             JOIN students st ON st.id = rcr.student_id
             WHERE rcr.verification_code = ?
             LIMIT 1'
        );
        $stmt->execute([$code]);
        $row = $stmt->fetch();
        if (!$row) {
            http_response_code(404);
            echo json_encode(['verified' => false, 'error' => 'Report card verification code not found in official ledger.']);
            exit;
        }
        $cfgStmt = $pdo->prepare('SELECT allow_public_qr_verification FROM report_card_scanner_configs WHERE school_id = ?');
        $cfgStmt->execute([(int) $row['school_id']]);
        $cfg = $cfgStmt->fetch();
        if ($cfg && empty($cfg['allow_public_qr_verification'])) {
            http_response_code(403);
            echo json_encode(['verified' => false, 'error' => 'Public report card verification is restricted by this school.']);
            exit;
        }
        echo json_encode(['verified' => $row['status'] === 'VALID', 'reportCard' => $row]);
        exit;
    } catch (Throwable) {
        http_response_code(500);
        echo json_encode(['verified' => false, 'error' => 'Report card verification lookup failed.']);
        exit;
    }
}

// Secured HTTP cron endpoint for cron-restricted PHP hosts (e.g. InfinityFree)
if ($method === 'POST' && $uriPath === '/api/cron/reminders') {
    $expectedSecret = Env::get('CRON_SECRET', '');
    $provided = $extractBearerToken();
    if ($expectedSecret === '' || $provided === '' || !hash_equals($expectedSecret, $provided)) {
        http_response_code(403);
        echo json_encode(['error' => 'Unauthorized cron trigger.']);
        exit;
    }
    $dueCount = 0;
    try {
        $pdo = Database::connect($dbConfig);
        $row = $pdo->query("SELECT COUNT(*) AS cnt FROM scheduled_reminders WHERE status = 'SCHEDULED' AND scheduled_for <= CURRENT_TIMESTAMP")->fetch();
        $dueCount = (int) ($row['cnt'] ?? 0);
    } catch (Throwable) {
        $dueCount = 0;
    }
    echo json_encode([
        'ok' => true,
        'checkedAt' => date('c'),
        'dueRemindersQueued' => $dueCount,
        'message' => 'Reminder dispatch check executed.',
    ]);
    exit;
}

http_response_code(404);
echo json_encode(['error' => 'Endpoint not found on PHP runtime.', 'path' => $uriPath]);
