import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import path from 'path';
import { db } from './db.ts';

export type UserRole =
  | 'platform_super_admin'
  | 'school_owner'
  | 'principal'
  | 'bursar'
  | 'accountant'
  | 'admissions_officer'
  | 'teacher'
  | 'parent'
  | 'student';

const DEFAULT_SUPER_ADMIN_ALLOWLIST = [
  'kreboy603@gmail.com',
  'archinova360@gmail.com',
  'madeccco@gmail.com',
];

export function getAllowedSuperAdminEmails(): string[] {
  const raw = process.env.SUPER_ADMIN_ALLOWLIST_EMAILS?.trim();
  if (!raw) return DEFAULT_SUPER_ADMIN_ALLOWLIST;
  const parsed = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : DEFAULT_SUPER_ADMIN_ALLOWLIST;
}

export function isAllowedSuperAdminEmail(email: string): boolean {
  return getAllowedSuperAdminEmails().includes(email.trim().toLowerCase());
}

export interface AuthUser {
  id: number;
  school_id: number | null;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  language: 'en' | 'fr';
  mfa_enabled: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      effectiveSchoolId?: number | null;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: number, ip: string, userAgent: string): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, expires_at, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?)`
  ).run(tokenHash, userId, expiresAt, ip, userAgent.slice(0, 250));

  return { token, expiresAt };
}

export function deleteSessionByToken(token: string): void {
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(hashToken(token));
}

export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Invalid authentication token.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT u.id, u.school_id, u.full_name, u.email, u.phone, u.role, u.language, u.mfa_enabled, u.is_active, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(hashToken(token)) as (AuthUser & { is_active: number; expires_at: string }) | undefined;

  if (!row || !row.is_active) {
    res.status(401).json({ error: 'Session expired or inactive.' });
    return;
  }

  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(hashToken(token));
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  if (row.role === 'platform_super_admin' && !isAllowedSuperAdminEmail(row.email)) {
    res.status(403).json({ error: 'This account is not authorized for Platform Super Admin access.' });
    return;
  }

  req.user = {
    id: row.id,
    school_id: row.school_id,
    full_name: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    language: row.language,
    mfa_enabled: row.mfa_enabled,
  };

  // Multi-tenant isolation resolution:
  // Non-super-admins are strictly locked to their own school_id.
  if (row.role === 'platform_super_admin') {
    const requestedSchoolId = req.headers['x-school-id'] ?? req.query.schoolId;
    req.effectiveSchoolId = requestedSchoolId ? Number(requestedSchoolId) : row.school_id;
  } else {
    req.effectiveSchoolId = row.school_id;
  }

  next();
}

export function requireRoles(...allowed: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action.' });
      return;
    }
    if (req.user.role === 'platform_super_admin' && !isAllowedSuperAdminEmail(req.user.email)) {
      res.status(403).json({ error: 'This account is not authorized for Platform Super Admin access.' });
      return;
    }
    next();
  };
}

export function requireSchoolContext(req: Request, res: Response, next: NextFunction): void {
  if (!req.effectiveSchoolId || Number.isNaN(req.effectiveSchoolId)) {
    res.status(400).json({ error: 'Active school tenant context is required.' });
    return;
  }
  next();
}

export function validateUploadedFile(buffer: Buffer, originalName: string, mimeType: string): {
  valid: boolean;
  ext: string;
  detectedMime: string;
  error?: string;
} {
  const ext = path.extname(originalName).toLowerCase();
  const allowedExts = ['.jpg', '.jpeg', '.png', '.pdf'];
  if (!allowedExts.includes(ext)) {
    return { valid: false, ext, detectedMime: mimeType, error: 'Only JPG, JPEG, PNG, and PDF files are permitted.' };
  }
  if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
    return { valid: false, ext, detectedMime: mimeType, error: 'File must be between 1 byte and 10 MB.' };
  }

  // Inspect actual file magic bytes
  const isPdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;

  if (ext === '.pdf' && isPdf) {
    return { valid: true, ext: '.pdf', detectedMime: 'application/pdf' };
  }
  if ((ext === '.jpg' || ext === '.jpeg') && isJpeg) {
    return { valid: true, ext: '.jpg', detectedMime: 'image/jpeg' };
  }
  if (ext === '.png' && isPng) {
    return { valid: true, ext: '.png', detectedMime: 'image/png' };
  }

  return {
    valid: false,
    ext,
    detectedMime: mimeType,
    error: 'File contents do not match the declared file extension.',
  };
}

export function sanitizeSvgContent(rawSvg: string): string | null {
  const trimmed = rawSvg.trim();
  if (!/<svg[\s>]/i.test(trimmed)) return null;
  let cleaned = trimmed
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(iframe|object|embed|applet|meta|link)[\s\S]*?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '$1=""')
    .replace(/(href|xlink:href)\s*=\s*("\s*https?:[^"]*"|'\s*https?:[^']*')/gi, '$1=""');
  if (!/<svg[\s>]/i.test(cleaned)) return null;
  return cleaned;
}

export function validateBrandingAssetFile(buffer: Buffer, originalName: string, mimeType: string): {
  valid: boolean;
  ext: string;
  detectedMime: string;
  sanitizedBuffer?: Buffer;
  error?: string;
} {
  const ext = path.extname(originalName).toLowerCase();
  const allowedExts = ['.jpg', '.jpeg', '.png', '.webp', '.svg'];
  if (!allowedExts.includes(ext)) {
    return { valid: false, ext, detectedMime: mimeType, error: 'Only PNG, JPG, JPEG, WebP, and sanitized SVG files are permitted.' };
  }
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    return { valid: false, ext, detectedMime: mimeType, error: 'Branding image must be between 1 byte and 5 MB.' };
  }

  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if ((ext === '.jpg' || ext === '.jpeg') && isJpeg) {
    return { valid: true, ext: '.jpg', detectedMime: 'image/jpeg', sanitizedBuffer: buffer };
  }
  if (ext === '.png' && isPng) {
    return { valid: true, ext: '.png', detectedMime: 'image/png', sanitizedBuffer: buffer };
  }
  if (ext === '.webp' && isWebp) {
    return { valid: true, ext: '.webp', detectedMime: 'image/webp', sanitizedBuffer: buffer };
  }
  if (ext === '.svg') {
    const sanitized = sanitizeSvgContent(buffer.toString('utf8'));
    if (!sanitized) {
      return { valid: false, ext, detectedMime: mimeType, error: 'Invalid or unsafe SVG content.' };
    }
    return {
      valid: true,
      ext: '.svg',
      detectedMime: 'image/svg+xml',
      sanitizedBuffer: Buffer.from(sanitized, 'utf8'),
    };
  }

  return {
    valid: false,
    ext,
    detectedMime: mimeType,
    error: 'Uploaded image file signature does not match its declared extension.',
  };
}

export function resolveSafePrivatePath(baseDir: string, storedFilename: string): string {
  const safeBase = path.resolve(baseDir);
  const resolved = path.resolve(safeBase, path.basename(storedFilename));
  if (!resolved.startsWith(safeBase + path.sep)) {
    throw new Error('Invalid file path traversal attempt.');
  }
  return resolved;
}

// Simple in-memory sliding-window rate limiter for sensitive endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
