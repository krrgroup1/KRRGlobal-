import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { db, initializeDatabase } from './server/db.ts';
import { academicAndConfigRouter } from './server/routes/academicAndConfig.ts';
import { admissionsAndAcademicsRouter } from './server/routes/admissionsAndAcademics.ts';
import { authAndSchoolsRouter } from './server/routes/authAndSchools.ts';
import { curriculumAndTradesRouter } from './server/routes/curriculumAndTrades.ts';
import { paymentsAndReceiptsRouter } from './server/routes/paymentsAndReceipts.ts';
import { reportCardScannerRouter } from './server/routes/reportCardScanner.ts';
import { backfillCompleteClassesForAllSchools } from './server/services/feeSnapshotService.ts';
import { processDueReminders } from './server/services/notificationService.ts';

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
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-School-Id');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Dynamic XML Sitemap (ONLY public landing, published school pages & active school profiles — never private data)
  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
    const schools = db.prepare(`SELECT id, slug, created_at FROM schools WHERE is_active = 1`).all() as Array<{
      id: number;
      slug: string;
      created_at: string;
    }>;

    const pageUrls: string[] = [];
    for (const s of schools) {
      pageUrls.push(
        `<url><loc>${baseUrl}/?school=${encodeURIComponent(s.slug)}</loc><lastmod>${s.created_at.slice(0, 10)}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`
      );
      const publishedPages = db
        .prepare(`SELECT slug, updated_at FROM school_public_pages WHERE school_id = ? AND status = 'PUBLISHED'`)
        .all(s.id) as Array<{ slug: string; updated_at: string }>;
      for (const p of publishedPages) {
        pageUrls.push(
          `<url><loc>${baseUrl}/?school=${encodeURIComponent(s.slug)}&amp;page=${encodeURIComponent(p.slug)}</loc><lastmod>${String(p.updated_at || s.created_at).slice(0, 10)}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>`
        );
      }
    }

    const urls = [
      `<url><loc>${baseUrl}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>`,
      `<url><loc>${baseUrl}/?view=verify</loc><changefreq>monthly</changefreq><priority>0.6</priority></url>`,
      ...pageUrls,
    ];

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`
    );
  });

  // Robots.txt keeping private dashboards, uploads, and API out of search engines
  app.get('/robots.txt', (req, res) => {
    const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(
      `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /private_storage/\nSitemap: ${baseUrl}/sitemap.xml\n`
    );
  });

  // Dynamic ads.txt reflecting configured school AdSense publisher IDs
  app.get('/ads.txt', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT DISTINCT adsense_publisher_id, ads_txt_content
         FROM website_advertising_settings
         WHERE ads_enabled = 1 AND adsense_publisher_id != ''`
      )
      .all() as Array<{ adsense_publisher_id: string; ads_txt_content: string }>;

    const lines = new Set<string>();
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
      res.json({ ok: true, database: 'OPERATIONAL', appliedMigrations: migs });
    } catch (err) {
      res.status(503).json({ ok: false, database: 'CONNECTION_FAILED', error: (err as Error).message });
    }
  });

  // API routes
  app.use('/api', authAndSchoolsRouter);
  app.use('/api', admissionsAndAcademicsRouter);
  app.use('/api', paymentsAndReceiptsRouter);
  app.use('/api', academicAndConfigRouter);
  app.use('/api', curriculumAndTradesRouter);
  app.use('/api', reportCardScannerRouter);

  // Deployment deliverables inventory endpoint
  app.get('/api/deployment/deliverables', (_req, res) => {
    const targets = [
      {
        id: 'php-core',
        name: 'Core PHP 8.2+ Modular Backend',
        path: 'php-core/',
        notes: 'PDO MySQL/PostgreSQL, scrypt/password_hash Auth, CSRF, Tenant Isolation, Mobile Money Verification, PDF Receipts, Cron Scheduler.',
      },
      {
        id: 'install-wizard',
        name: 'PHP Installation Wizard',
        path: 'php-core/public/install.php',
        notes: 'Verifies live PHP version, PDO extensions, DB connectivity, private_storage permissions, SSL, and cron.',
      },
      {
        id: 'wordpress',
        name: 'WordPress Integration Plugin',
        path: 'php-core/wordpress-plugin/krr-global-school/krr-global-school.php',
        notes: 'Shortcodes ([krr_parent_portal], [krr_receipt_verify]), WP REST API proxy, Admin Settings.',
      },
      {
        id: 'cpanel',
        name: 'cPanel Shared Hosting Package',
        path: 'deploy/cpanel/',
        notes: '.htaccess security rules, private storage isolation, MySQL import, and cPanel cron setup.',
      },
      {
        id: 'infinityfree',
        name: 'InfinityFree Lightweight PHP/MySQL Package',
        path: 'deploy/infinityfree/',
        notes: 'Resource-conscious PHP/MySQL setup with secured HTTP external scheduler endpoint for cron-restricted hosting.',
      },
      {
        id: 'netlify',
        name: 'Netlify Static Frontend + External PHP API',
        path: 'deploy/netlify/netlify.toml',
        notes: 'Static Vite frontend with /api/* proxy rules pointing to external PHP backend (Netlify does not run conventional PHP).',
      },
      {
        id: 'vercel',
        name: 'Vercel Frontend + External PHP API',
        path: 'deploy/vercel/vercel.json',
        notes: 'Frontend SPA routing & API rewrite configuration to external PHP host or verified PHP runtime.',
      },
      {
        id: 'vps',
        name: 'Linux VPS (Nginx + PHP-FPM + Systemd/Cron)',
        path: 'deploy/vps/',
        notes: 'Nginx server block blocking /private_storage, PHP-FPM pool config, and cron job for reminders.',
      },
      {
        id: 'github-ci',
        name: 'GitHub CI/CD Workflow',
        path: '.github/workflows/ci.yml',
        notes: 'Automated PHP syntax checks, TypeScript typecheck, and build validation.',
      },
    ];
    res.json({ targets });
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

  // Automated Reminder Scheduler Interval (60s)
  setInterval(() => {
    processDueReminders().catch((err) => {
      console.error('Reminder scheduler error:', err);
    });
  }, 60_000);

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KRR GLOBAL server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KRR GLOBAL server:', err);
  process.exit(1);
});
