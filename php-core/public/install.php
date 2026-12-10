<?php
declare(strict_types=1);

/**
 * KRR GLOBAL — Live PHP Installation & Environment Diagnostic Wizard
 * Tests actual PHP version, extensions, DB connectivity, private storage writability, and SSL.
 */

header('Content-Type: text/html; charset=utf-8');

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
        'detail' => $loaded ? 'Loaded' : 'Missing required PHP extension',
    ];
}

$storageBase = dirname(__DIR__) . '/private_storage';
$storageWritable = is_dir($storageBase) ? is_writable($storageBase) : @mkdir($storageBase, 0750, true);
$checks['private_storage'] = [
    'label' => 'Private Storage Directory',
    'status' => $storageWritable ? 'PASS' : 'FAIL',
    'detail' => $storageWritable ? 'Writable outside public webroot' : 'Cannot write to private_storage/',
];

$isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
$checks['ssl'] = [
    'label' => 'HTTPS / SSL Transport',
    'status' => $isHttps ? 'PASS' : 'WARN',
    'detail' => $isHttps ? 'HTTPS active' : 'HTTP detected; enforce HTTPS in production',
];

$dbTestResult = null;
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $driver = $_POST['driver'] ?? 'mysql';
    $host = trim((string) ($_POST['host'] ?? '127.0.0.1'));
    $port = trim((string) ($_POST['port'] ?? '3306'));
    $db = trim((string) ($_POST['database'] ?? ''));
    $user = trim((string) ($_POST['username'] ?? ''));
    $pass = (string) ($_POST['password'] ?? '');

    try {
        $dsn = $driver === 'pgsql'
            ? sprintf('pgsql:host=%s;port=%s;dbname=%s', $host, $port, $db)
            : sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', $host, $port, $db);
        $pdo = new PDO($dsn, $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $pdo->query('SELECT 1');
        $dbTestResult = ['ok' => true, 'message' => 'Database connection succeeded. Ready to import schema.'];
    } catch (Throwable $e) {
        $dbTestResult = ['ok' => false, 'message' => 'Database connection failed: ' . $e->getMessage()];
    }
}
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>KRR GLOBAL — PHP Installation Wizard</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; }
    .container { max-width: 780px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 28px; }
    h1 { margin-top: 0; color: #0f2942; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; }
    th, td { text-align: left; padding: 10px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
    .PASS { color: #047857; font-weight: 700; }
    .WARN { color: #b45309; font-weight: 700; }
    .FAIL { color: #dc2626; font-weight: 700; }
    label { display: block; margin-top: 12px; font-size: 13px; font-weight: 600; }
    input, select { width: 100%; padding: 9px; margin-top: 4px; border: 1px solid #cbd5e1; border-radius: 6px; box-sizing: border-box; }
    button { margin-top: 16px; background: #0f2942; color: #fff; border: 0; padding: 10px 18px; border-radius: 6px; cursor: pointer; font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <h1>KRR GLOBAL — PHP Installation &amp; Compatibility Check</h1>
    <p>Verifying actual server capabilities before database migration.</p>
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

    <h2>Test Database Connection</h2>
    <?php if ($dbTestResult !== null): ?>
      <p style="font-weight:700;color:<?= $dbTestResult['ok'] ? '#047857' : '#dc2626' ?>">
        <?= htmlspecialchars($dbTestResult['message']) ?>
      </p>
    <?php endif; ?>
    <form method="post">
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
  </div>
</body>
</html>
