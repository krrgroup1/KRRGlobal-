<?php
declare(strict_types=1);

/**
 * KRR GLOBAL — Live PHP Installation & Environment Diagnostic Wizard
 * Compatible with cPanel (all registrars), InfinityFree (open_basedir htdocs/), and Linux VPS.
 * Supports locking via private_storage/.install.lock or INSTALL_LOCKED=true.
 */

$candidateRoots = [
    __DIR__ . '/krr_core',
    dirname(__DIR__),
    __DIR__,
];
$phpCoreRoot = dirname(__DIR__);
foreach ($candidateRoots as $cand) {
    if (is_dir($cand . '/src/Core') || is_dir($cand . '/database')) {
        $phpCoreRoot = $cand;
        break;
    }
}

if (is_file($phpCoreRoot . '/src/Core/Env.php')) {
    require_once $phpCoreRoot . '/src/Core/Env.php';
    \KrrGlobal\Core\Env::load($phpCoreRoot . '/.env');
    \KrrGlobal\Core\Env::load(dirname($phpCoreRoot) . '/.env');
    \KrrGlobal\Core\Env::load(__DIR__ . '/.env');
}

$storageBase = $phpCoreRoot . '/private_storage';
if (!is_dir($storageBase) && is_dir(dirname(__DIR__) . '/private_storage')) {
    $storageBase = dirname(__DIR__) . '/private_storage';
}
$lockFile = $storageBase . '/.install.lock';
$isLocked = is_file($lockFile) || strtolower((string) (getenv('INSTALL_LOCKED') ?: ($_ENV['INSTALL_LOCKED'] ?? ''))) === 'true';

header('Content-Type: text/html; charset=utf-8');
header('X-Robots-Tag: noindex, nofollow');
header('X-Content-Type-Options: nosniff');

if ($isLocked) {
    http_response_code(403);
    echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Installer Locked</title></head><body style="font-family:system-ui,sans-serif;padding:40px;background:#f8fafc;color:#0f172a;"><h1>KRR GLOBAL Installer Locked</h1><p>This diagnostic wizard is locked for production security. Remove <code>private_storage/.install.lock</code> or set <code>INSTALL_LOCKED=false</code> temporarily if maintenance diagnostics are needed.</p></body></html>';
    exit;
}

session_start([
    'cookie_httponly' => true,
    'cookie_samesite' => 'Strict',
]);
if (empty($_SESSION['krr_install_csrf'])) {
    $_SESSION['krr_install_csrf'] = bin2hex(random_bytes(24));
}

$checks = [];
$checks['php_version'] = [
    'label' => 'PHP 8.2+ Runtime',
    'status' => version_compare(PHP_VERSION, '8.2.0', '>=') ? 'PASS' : 'WARN',
    'detail' => 'Detected PHP ' . PHP_VERSION,
];

foreach (['pdo', 'pdo_mysql', 'mbstring', 'openssl', 'fileinfo', 'json'] as $ext) {
    $loaded = extension_loaded($ext);
    $checks['ext_' . $ext] = [
        'label' => 'Extension: ' . $ext,
        'status' => $loaded ? 'PASS' : 'FAIL',
        'detail' => $loaded ? 'Loaded' : 'Enable in cPanel -> Select PHP Version',
    ];
}

$envPresent = is_file($phpCoreRoot . '/.env') || is_file(dirname($phpCoreRoot) . '/.env') || is_file(__DIR__ . '/.env');
$checks['env_file'] = [
    'label' => 'Environment Configuration (.env)',
    'status' => $envPresent ? 'PASS' : 'WARN',
    'detail' => $envPresent ? 'Detected .env configuration' : 'Copy .env.example to .env and configure DB/CORS/SMTP credentials',
];

$storageWritable = is_dir($storageBase) ? is_writable($storageBase) : @mkdir($storageBase, 0750, true);
$checks['private_storage'] = [
    'label' => 'Private Storage Directory',
    'status' => $storageWritable ? 'PASS' : 'FAIL',
    'detail' => $storageWritable ? 'Writable (' . basename($storageBase) . '/)' : 'Cannot write to private_storage/',
];

$isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
$checks['ssl'] = [
    'label' => 'HTTPS / SSL Transport',
    'status' => $isHttps ? 'PASS' : 'WARN',
    'detail' => $isHttps ? 'HTTPS active' : 'HTTP detected; enable AutoSSL / Let\'s Encrypt in production',
];

$dbTestResult = null;
$schemaTablesStatus = [];
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $submittedCsrf = (string) ($_POST['csrf_token'] ?? '');
    if (!hash_equals((string) $_SESSION['krr_install_csrf'], $submittedCsrf)) {
        $dbTestResult = ['ok' => false, 'message' => 'Invalid CSRF security token. Please reload the page and retry.'];
    } elseif (($_POST['action'] ?? '') === 'lock_installer') {
        if ($storageWritable && @file_put_contents($lockFile, date('c')) !== false) {
            $dbTestResult = ['ok' => true, 'message' => 'Installer locked successfully via private_storage/.install.lock.'];
        } else {
            $dbTestResult = ['ok' => false, 'message' => 'Unable to write lock file. Delete install.php manually for production security.'];
        }
    } else {
        $driver = $_POST['driver'] ?? 'mysql';
        $host = trim((string) ($_POST['host'] ?? '127.0.0.1'));
        $port = trim((string) ($_POST['port'] ?? ($driver === 'pgsql' ? '5432' : '3306')));
        $db = trim((string) ($_POST['database'] ?? ''));
        $user = trim((string) ($_POST['username'] ?? ''));
        $pass = (string) ($_POST['password'] ?? '');

        try {
            $dsn = $driver === 'pgsql'
                ? sprintf('pgsql:host=%s;port=%s;dbname=%s', $host, $port, $db)
                : sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', $host, $port, $db);
            $pdo = new PDO($dsn, $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
            $pdo->query('SELECT 1');

            $expectedTables = ['schools', 'users', 'saas_subscription_plans', 'teacher_assignments', 'student_assessments', 'schema_migrations'];
            foreach ($expectedTables as $tbl) {
                try {
                    $pdo->query("SELECT 1 FROM {$tbl} LIMIT 1");
                    $schemaTablesStatus[$tbl] = 'PRESENT';
                } catch (Throwable) {
                    $schemaTablesStatus[$tbl] = 'MISSING';
                }
            }
            $missingCount = count(array_filter($schemaTablesStatus, static fn (string $v): bool => $v === 'MISSING'));
            $dbTestResult = [
                'ok' => true,
                'message' => $missingCount === 0
                    ? 'Database connection succeeded and core tables (Migrations 001–005) are present.'
                    : 'Database connected, but ' . $missingCount . ' expected tables are missing. Import schema_mysql.sql + migrations 002–005 via phpMyAdmin.',
            ];
        } catch (Throwable $e) {
            $dbTestResult = ['ok' => false, 'message' => 'Database connection failed: ' . $e->getMessage()];
        }
    }
}
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>KRR GLOBAL — PHP Installation &amp; Compatibility Check</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; }
    .container { max-width: 820px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 28px; }
    h1 { margin-top: 0; color: #0f2942; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; }
    th, td { text-align: left; padding: 10px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
    .PASS, .PRESENT { color: #047857; font-weight: 700; }
    .WARN { color: #b45309; font-weight: 700; }
    .FAIL, .MISSING { color: #dc2626; font-weight: 700; }
    label { display: block; margin-top: 12px; font-size: 13px; font-weight: 600; }
    input, select { width: 100%; padding: 9px; margin-top: 4px; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box; }
    button { margin-top: 16px; background: #0f2942; color: #fff; border: 0; padding: 10px 18px; border-radius: 6px; cursor: pointer; font-weight: 600; }
    .btn-danger { background: #991b1b; }
  </style>
</head>
<body>
  <div class="container">
    <h1>KRR GLOBAL — PHP Installation &amp; Compatibility Check</h1>
    <p>Verifying server capabilities for cPanel, InfinityFree, registrar shared hosting, and Linux VPS.</p>
    <table>
      <thead><tr><th>Check</th><th>Status</th><th>Details</th></tr></thead>
      <tbody>
        <?php foreach ($checks as $c): ?>
          <tr>
            <td><?= htmlspecialchars($c['label']) ?></td>
            <td class="<?= htmlspecialchars($c['status']) ?>"><?= htmlspecialchars($c['status']) ?></td>
            <td><?= htmlspecialchars($c['detail']) ?></td>
          </tr>
        <?php endforeach; ?>
      </tbody>
    </table>

    <h2>Test Database &amp; Migration Readiness</h2>
    <?php if ($dbTestResult !== null): ?>
      <p style="font-weight:700;color:<?= $dbTestResult['ok'] ? '#047857' : '#dc2626' ?>">
        <?= htmlspecialchars($dbTestResult['message']) ?>
      </p>
    <?php endif; ?>
    <?php if (!empty($schemaTablesStatus)): ?>
      <table>
        <thead><tr><th>Table</th><th>Status</th></tr></thead>
        <tbody>
          <?php foreach ($schemaTablesStatus as $tbl => $st): ?>
            <tr><td><code><?= htmlspecialchars($tbl) ?></code></td><td class="<?= htmlspecialchars($st) ?>"><?= htmlspecialchars($st) ?></td></tr>
          <?php endforeach; ?>
        </tbody>
      </table>
    <?php endif; ?>
    <form method="post">
      <input type="hidden" name="csrf_token" value="<?= htmlspecialchars((string) $_SESSION['krr_install_csrf']) ?>" />
      <label>Database Driver
        <select name="driver"><option value="mysql">MySQL / MariaDB</option><option value="pgsql">PostgreSQL</option></select>
      </label>
      <label>Host <input name="host" value="127.0.0.1" required /></label>
      <label>Port <input name="port" value="3306" required /></label>
      <label>Database Name <input name="database" required /></label>
      <label>Username <input name="username" required /></label>
      <label>Password <input type="password" name="password" /></label>
      <button type="submit">Test Live Database Connectivity</button>
    </form>

    <hr style="margin:28px 0;border:none;border-top:1px solid #e2e8f0;" />
    <h3>Lock Installer After Production Verification</h3>
    <p style="font-size:13px;color:#475569;">Once all checks pass and migrations 001–005 are imported, lock this wizard or delete <code>install.php</code>.</p>
    <form method="post">
      <input type="hidden" name="csrf_token" value="<?= htmlspecialchars((string) $_SESSION['krr_install_csrf']) ?>" />
      <input type="hidden" name="action" value="lock_installer" />
      <button type="submit" class="btn-danger">Lock Production Installer</button>
    </form>
  </div>
</body>
</html>
