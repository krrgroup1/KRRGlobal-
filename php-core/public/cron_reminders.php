<?php
declare(strict_types=1);

/**
 * KRR GLOBAL — Scheduled Payment Reminder CLI / Cron Entrypoint
 * Run via Linux VPS / cPanel cron: 0,5,10,15,20,25,30,35,40,45,50,55 * * * * php /path/to/public_html/cron_reminders.php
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
    spl_autoload_register(static function (string $class) use ($phpCoreRoot): void {
        $prefix = 'KrrGlobal\\';
        if (!str_starts_with($class, $prefix)) {
            return;
        }
        $file = $phpCoreRoot . '/src/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
        if (is_file($file)) {
            require_once $file;
        }
    });
}

use KrrGlobal\Core\Database;
use KrrGlobal\Core\Env;

Env::load($phpCoreRoot . '/.env');
Env::load(dirname($phpCoreRoot) . '/.env');
Env::load(__DIR__ . '/.env');

$dueCount = 0;
try {
    $pdo = Database::connect([
        'driver' => Env::get('DB_CONNECTION', 'mysql'),
        'host' => Env::get('DB_HOST', '127.0.0.1'),
        'port' => Env::get('DB_PORT', Env::get('DB_CONNECTION', 'mysql') === 'pgsql' ? '5432' : '3306'),
        'database' => Env::get('DB_DATABASE', 'krr_global'),
        'username' => Env::get('DB_USERNAME', ''),
        'password' => Env::get('DB_PASSWORD', ''),
    ]);
    $row = $pdo->query("SELECT COUNT(*) AS cnt FROM scheduled_reminders WHERE status = 'SCHEDULED' AND scheduled_for <= CURRENT_TIMESTAMP")->fetch();
    $dueCount = (int) ($row['cnt'] ?? 0);
} catch (Throwable $e) {
    fwrite(STDERR, '[' . date('c') . '] KRR GLOBAL reminder DB check skipped/error: ' . $e->getMessage() . "\n");
}

echo '[' . date('c') . "] KRR GLOBAL reminder worker check completed (due queued: {$dueCount}).\n";
