import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const cwd = process.cwd();
const dbPath = path.resolve(cwd, 'data', 'krr_global.db');
const storageDir = path.resolve(cwd, 'private_storage');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = path.resolve(cwd, 'backups', `krr-backup-${stamp}`);

async function runBackup() {
  if (!fs.existsSync(dbPath)) {
    console.error(`Source database not found at ${dbPath}`);
    process.exit(1);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const backupDbPath = path.join(outDir, 'krr_global.db');

  const srcDb = new Database(dbPath, { readonly: true });
  try {
    await srcDb.backup(backupDbPath);
  } finally {
    srcDb.close();
  }

  // Verify integrity of the point-in-time snapshot
  const checkDb = new Database(backupDbPath, { readonly: true });
  let integrity = 'unknown';
  try {
    const row = checkDb.prepare('PRAGMA integrity_check').get();
    integrity = row?.integrity_check ?? 'failed';
  } finally {
    checkDb.close();
  }
  if (integrity !== 'ok') {
    console.error(`Backup SQLite integrity check failed: ${integrity}`);
    process.exit(1);
  }

  // Copy private_storage media safely
  const storageBackupDir = path.join(outDir, 'private_storage');
  if (fs.existsSync(storageDir)) {
    fs.cpSync(storageDir, storageBackupDir, { recursive: true, force: true });
  }

  console.log(`KRR GLOBAL backup completed & verified (${integrity}): ${outDir}`);
}

runBackup().catch((err) => {
  console.error('Backup failed:', err);
  process.exit(1);
});
