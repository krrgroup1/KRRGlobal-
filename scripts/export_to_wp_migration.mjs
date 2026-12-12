import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

const ROOT = process.cwd();
const DB_PATH = path.join(ROOT, 'data', 'krr_global.db');
const BACKUPS_DIR = path.join(ROOT, 'backups');

function main() {
  if (!fs.existsSync(DB_PATH)) {
    console.error(`Database not found at ${DB_PATH}`);
    process.exit(1);
  }

  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });

  const schools = db.prepare(`SELECT * FROM schools ORDER BY id ASC`).all();
  const users = db
    .prepare(
      `SELECT id, school_id, full_name, email, phone, password_hash, role, language, is_active, created_at
       FROM users ORDER BY id ASC`
    )
    .all();
  const students = db.prepare(`SELECT * FROM students ORDER BY id ASC`).all();
  const officialReceipts = db.prepare(`SELECT * FROM official_receipts ORDER BY id ASC`).all();
  const classes = db.prepare(`SELECT * FROM classes ORDER BY id ASC`).all();
  const subjects = db.prepare(`SELECT * FROM subjects ORDER BY id ASC`).all();
  db.close();

  const snapshot = {
    exportedAt: new Date().toISOString(),
    sourceProvider: 'sqlite',
    nonDestructive: true,
    counts: {
      schools: schools.length,
      users: users.length,
      students: students.length,
      official_receipts: officialReceipts.length,
    },
    schools,
    users,
    students,
    official_receipts: officialReceipts,
    classes,
    subjects,
  };

  const json = JSON.stringify(snapshot, null, 2);
  const sha256 = crypto.createHash('sha256').update(json).digest('hex');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outFile = path.join(BACKUPS_DIR, `krr-wp-migration-snapshot-${stamp}.json`);
  fs.writeFileSync(outFile, json);
  fs.writeFileSync(`${outFile}.sha256`, `${sha256}  ${path.basename(outFile)}\n`);
  console.log(`Exported read-only migration snapshot: ${outFile} (SHA-256: ${sha256})`);
}

main();
