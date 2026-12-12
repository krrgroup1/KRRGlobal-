import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { db, initializeDatabase, STORAGE_BASE_DIR } from './server/db.ts';
import { academicAndConfigRouter, getDefaultPublicPagesForSchool } from './server/routes/academicAndConfig.ts';
import { admissionsAndAcademicsRouter } from './server/routes/admissionsAndAcademics.ts';
import { authAndSchoolsRouter } from './server/routes/authAndSchools.ts';
import { curriculumAndTradesRouter } from './server/routes/curriculumAndTrades.ts';
import { developerApiRouter } from './server/routes/developerApi.ts';
import { operationsAndPortalRouter } from './server/routes/operationsAndPortal.ts';
import { paymentsAndReceiptsRouter } from './server/routes/paymentsAndReceipts.ts';
import { reportCardScannerRouter } from './server/routes/reportCardScanner.ts';
import { saasControlRouter } from './server/routes/saasControl.ts';
import { teacherPortalRouter } from './server/routes/teacherPortal.ts';
import { wordpressBridgeRouter } from './server/routes/wordpressBridge.ts';
import { backfillCompleteClassesForAllSchools } from './server/services/feeSnapshotService.ts';
import { processDueReminders } from './server/services/notificationService.ts';
import { getPlatformSettings } from './server/services/saasService.ts';

dotenv.config();

async function startServer() {
  initializeDatabase();
  backfillCompleteClassesForAllSchools();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // Basic security headers (compatible with AI Studio iframe preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Strict origin allowlist when decoupled static hosts (Netlify/Vercel) call /api/* directly
  const allowedOrigins = new Set(
    String(process.env.CORS_ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  app.use('/api', (req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-School-Id, X-API-Key, X-Requested-With, Accept');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Dynamic XML Sitemap (ONLY public SaaS pages, published school pages & active school profiles — never private data)
  app.get('/sitemap.xml', (req, res) => {
    const saasCfg = getPlatformSettings();
    if (!saasCfg.sitemap_enabled) {
      res.status(404).send('Sitemap disabled by platform administrator.');
      return;
    }

    const baseUrl =
      saasCfg.canonical_base_url?.replace(/\/$/, '') ||
      process.env.APP_URL?.replace(/\/$/, '') ||
      `${req.protocol}://${req.get('host')}`;
    const schools = db.prepare(`SELECT * FROM schools WHERE is_active = 1`).all() as Array<
      Record<string, unknown> & { id: number; slug: string; created_at: string }
    >;

    const pageUrls: string[] = [];
    for (const s of schools) {
      pageUrls.push(
        `<url><loc>${baseUrl}/?school=${encodeURIComponent(s.slug)}</loc><lastmod>${String(s.created_at).slice(0, 10)}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`
      );
      const savedPages = db
        .prepare(`SELECT slug, status, updated_at FROM school_public_pages WHERE school_id = ?`)
        .all(s.id) as Array<{ slug: string; status: string; updated_at: string }>;
      const bySlug = new Map(savedPages.map((p) => [p.slug, p]));
      const defaults = getDefaultPublicPagesForSchool(s);
      const seenSlugs = new Set<string>();

      for (const def of defaults) {
        const override = bySlug.get(def.slug);
        if (override && override.status !== 'PUBLISHED') continue;
        seenSlugs.add(def.slug);
        const lastMod = String(override?.updated_at || s.created_at).slice(0, 10);
        pageUrls.push(
          `<url><loc>${baseUrl}/?school=${encodeURIComponent(s.slug)}&amp;page=${encodeURIComponent(def.slug)}</loc><lastmod>${lastMod}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>`
        );
      }

      for (const p of savedPages) {
        if (p.status !== 'PUBLISHED' || seenSlugs.has(p.slug)) continue;
        pageUrls.push(
          `<url><loc>${baseUrl}/?school=${encodeURIComponent(s.slug)}&amp;page=${encodeURIComponent(p.slug)}</loc><lastmod>${String(p.updated_at || s.created_at).slice(0, 10)}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>`
        );
      }
    }

    const platformViews = ['about', 'features', 'pricing', 'faq', 'contact', 'privacy', 'terms', 'payment-policy', 'verify'];
    const urls = [
      `<url><loc>${baseUrl}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>`,
      ...platformViews.map(
        (v) => `<url><loc>${baseUrl}/?view=${v}</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>`
      ),
      ...pageUrls,
    ];

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`
    );
  });

  // Robots.txt keeping private dashboards, uploads, onboarding proofs, and API out of search engines
  app.get('/robots.txt', (req, res) => {
    const saasCfg = getPlatformSettings();
    const baseUrl =
      saasCfg.canonical_base_url?.replace(/\/$/, '') ||
      process.env.APP_URL?.replace(/\/$/, '') ||
      `${req.protocol}://${req.get('host')}`;
    const noindex = String(saasCfg.robots_directive || '').toLowerCase().includes('noindex');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(
      noindex
        ? `User-agent: *\nDisallow: /\n`
        : `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /private_storage/\n${saasCfg.sitemap_enabled ? `Sitemap: ${baseUrl}/sitemap.xml\n` : ''}`
    );
  });

  // Dynamic ads.txt reflecting platform & school AdSense publisher IDs
  app.get('/ads.txt', (_req, res) => {
    const saasCfg = getPlatformSettings();
    const rows = db
      .prepare(
        `SELECT DISTINCT adsense_publisher_id, ads_txt_content
         FROM website_advertising_settings
         WHERE ads_enabled = 1 AND adsense_publisher_id != ''`
      )
      .all() as Array<{ adsense_publisher_id: string; ads_txt_content: string }>;

    const lines = new Set<string>();
    if (saasCfg.adsense_enabled && saasCfg.adsense_publisher_id) {
      const pubId = saasCfg.adsense_publisher_id.replace(/^ca-/, '');
      lines.add(`google.com, ${pubId}, DIRECT, f08c47fec0942fa0`);
    }
    for (const r of rows) {
      if (r.ads_txt_content?.trim()) {
        for (const l of r.ads_txt_content.split('\n')) {
          const t = l.trim();
          if (t) lines.add(t);
        }
      } else if (r.adsense_publisher_id) {
        const pubId = r.adsense_publisher_id.replace(/^ca-/, '');
        lines.add(`google.com, ${pubId}, DIRECT, f08c47fec0942fa0`);
      }
    }

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(
      lines.size > 0
        ? Array.from(lines).join('\n') + '\n'
        : '# KRR GLOBAL ads.txt — No AdSense publisher currently active\n'
    );
  });

  // Lightweight readiness & DB connectivity probe
  app.get('/api/health', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      const migs = (db.prepare('SELECT COUNT(*) AS cnt FROM schema_migrations').get() as { cnt: number }).cnt;
      let storageWritable = false;
      try {
        fs.accessSync(STORAGE_BASE_DIR, fs.constants.W_OK);
        storageWritable = true;
      } catch {
        storageWritable = false;
      }
      res.json({
        ok: true,
        database: 'OPERATIONAL',
        appliedMigrations: migs,
        privateStorage: storageWritable ? 'OPERATIONAL' : 'NOT_WRITABLE',
      });
    } catch (err) {
      res.status(503).json({ ok: false, database: 'CONNECTION_FAILED', error: (err as Error).message });
    }
  });

  // API routes
  app.use('/api', authAndSchoolsRouter);
  app.use('/api', saasControlRouter);
  app.use('/api', admissionsAndAcademicsRouter);
  app.use('/api', paymentsAndReceiptsRouter);
  app.use('/api', academicAndConfigRouter);
  app.use('/api', curriculumAndTradesRouter);
  app.use('/api', reportCardScannerRouter);
  app.use('/api', operationsAndPortalRouter);
  app.use('/api', teacherPortalRouter);
  app.use('/api', developerApiRouter);
  app.use('/api', wordpressBridgeRouter);

  // Deployment deliverables inventory endpoint
  app.get('/api/deployment/deliverables', (_req, res) => {
    const targets = [
      {
        id: 'php-core',
        name: 'Core PHP 8.2+ Modular Backend (Migrations 001–005)',
        path: 'php-core/',
        notes: 'PDO MySQL/PostgreSQL (including Migration 005 teacher & assessment tables), Authorization Bearer passthrough, Tenant Isolation, Mobile Money Verification, Cron Scheduler.',
      },
      {
        id: 'install-wizard',
        name: 'PHP Installation & Compatibility Wizard',
        path: 'php-core/public/install.php',
        notes: 'Verifies live PHP 8.2+, PDO extensions, DB tables (001–005), private_storage permissions, SSL, CSRF-protected DB probe, and one-click installer lock.',
      },
      {
        id: 'wordpress',
        name: 'WordPress Integration Plugin (v1.2.0)',
        path: 'php-core/wordpress-plugin/krr-global-school/krr-global-school.php',
        notes: 'Shortcodes ([krr_parent_portal], [krr_admissions_apply], [krr_school_portal], [krr_receipt_verify], [krr_report_card_verify]) + inline WP REST proxy.',
      },
      {
        id: 'cpanel',
        name: 'All Registrars cPanel Hosting Package (PHP & Node.js)',
        path: 'deploy/cpanel/',
        notes: 'GoDaddy, Namecheap, Bluehost, Hostinger, SiteGround, DirectAdmin, Plesk: FastCGI Authorization passthrough, proxy-safe SSL, private storage deny rules, and cron.',
      },
      {
        id: 'infinityfree',
        name: 'InfinityFree Self-Contained htdocs Package',
        path: 'deploy/infinityfree/',
        notes: 'open_basedir-safe htdocs/krr_core layout, MySQL 001–005 import guide, and Bearer-secured HTTP external cron endpoint (/api/cron/reminders).',
      },
      {
        id: 'netlify',
        name: 'Netlify Static Frontend + External API',
        path: 'netlify.toml',
        notes: 'Root netlify.toml + deploy/netlify/netlify.toml with Node 22 build, immutable asset caching, security headers, and /api/* backend proxy.',
      },
      {
        id: 'vercel',
        name: 'Vercel Frontend + External API',
        path: 'deploy/vercel/vercel.json',
        notes: 'Frontend SPA routing & API rewrite configuration to external PHP/Node backend.',
      },
      {
        id: 'vps',
        name: 'Linux VPS (Nginx + PHP-FPM / Node.js)',
        path: 'deploy/vps/',
        notes: 'Nginx server block blocking /private_storage, PHP-FPM pool config, graceful SQLite WAL shutdown, and cron reminders.',
      },
      {
        id: 'github-ci',
        name: 'GitHub CI/CD & Multi-Host Packager',
        path: '.github/workflows/ci.yml',
        notes: 'Automated TypeScript lint, Vite build, Sections 1–41 acceptance tests, PHP 8.2 syntax lint, and npm run package:deployments bundler.',
      },
    ];
    res.json({ targets, packagerCommand: 'npm run package:deployments' });
  });

  // Never allow unmatched /api/* routes to fall through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Vite middleware in development, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found.');
      }
    });
  }

  // Production-safe Express JSON error handler (prevents raw stack trace leakage)
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const e = err as { name?: string; code?: string; status?: number; message?: string };
    if (e?.name === 'MulterError') {
      const msg =
        e.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded file exceeds the maximum allowed size.'
          : e.message || 'Invalid file upload request.';
      res.status(400).json({ error: msg });
      return;
    }
    const status = typeof e?.status === 'number' && e.status >= 400 && e.status < 600 ? e.status : 500;
    console.error(`[API Error] ${req.method} ${req.path}:`, err);
    res.status(status).json({
      error: status >= 500 ? 'An unexpected server error occurred. Please try again.' : e?.message || 'Request failed.',
    });
  });

  // Automated Reminder Scheduler Interval (60s)
  const reminderTimer = setInterval(() => {
    processDueReminders().catch((err) => {
      console.error('Reminder scheduler error:', err);
    });
  }, 60_000);

  const PORT = Number(process.env.PORT || 3000);
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`KRR GLOBAL server listening on http://0.0.0.0:${PORT}`);
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`Received ${signal}; shutting down KRR GLOBAL cleanly...`);
    clearInterval(reminderTimer);
    server.close(() => {
      try {
        db.pragma('wal_checkpoint(TRUNCATE)');
        db.close();
      } catch (err) {
        console.error('SQLite clean shutdown error:', err);
      }
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start KRR GLOBAL server:', err);
  process.exit(1);
});
