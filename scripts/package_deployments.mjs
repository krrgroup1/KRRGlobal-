import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const OUT_ROOT = path.join(ROOT, 'deploy_packages');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyTree(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.cpSync(src, dest, { recursive: true, force: true });
}

function createPrivateStorageSkeleton(targetDir) {
  const dirs = ['proofs', 'receipts', 'documents', 'branding', 'signatures', 'scanner', 'saas_proofs', 'dev_proofs'];
  ensureDir(targetDir);
  for (const d of dirs) {
    ensureDir(path.join(targetDir, d));
  }
  fs.writeFileSync(
    path.join(targetDir, '.htaccess'),
    'Options -Indexes\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n'
  );
  fs.writeFileSync(path.join(targetDir, 'index.php'), "<?php http_response_code(403); exit;\n");
}

function main() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    console.log('dist/ not found; running npm run build...');
    execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
      cwd: ROOT,
      stdio: 'inherit',
    });
  }

  fs.rmSync(OUT_ROOT, { recursive: true, force: true });
  ensureDir(OUT_ROOT);

  // 1. Netlify static bundle
  const netlifyDir = path.join(OUT_ROOT, 'netlify-static');
  copyTree(DIST_DIR, netlifyDir);
  fs.copyFileSync(path.join(ROOT, 'netlify.toml'), path.join(netlifyDir, 'netlify.toml'));

  // 2. Vercel static bundle
  const vercelDir = path.join(OUT_ROOT, 'vercel-static');
  copyTree(DIST_DIR, vercelDir);
  fs.copyFileSync(path.join(ROOT, 'deploy/vercel/vercel.json'), path.join(vercelDir, 'vercel.json'));

  // 3. Universal Registrar cPanel PHP + SPA Bundle (supports both outside-webroot and open_basedir)
  const cpanelDir = path.join(OUT_ROOT, 'cpanel-php-bundle');
  const cpanelPublic = path.join(cpanelDir, 'public_html');
  const cpanelCore = path.join(cpanelDir, 'krr_core');
  copyTree(DIST_DIR, cpanelPublic);
  copyTree(path.join(ROOT, 'php-core/public'), cpanelPublic);
  fs.copyFileSync(path.join(ROOT, 'deploy/cpanel/.htaccess'), path.join(cpanelPublic, '.htaccess'));
  copyTree(path.join(ROOT, 'php-core/src'), path.join(cpanelCore, 'src'));
  copyTree(path.join(ROOT, 'php-core/database'), path.join(cpanelCore, 'database'));
  fs.copyFileSync(path.join(ROOT, 'php-core/composer.json'), path.join(cpanelCore, 'composer.json'));
  fs.copyFileSync(path.join(ROOT, '.env.example'), path.join(cpanelCore, '.env.example'));
  createPrivateStorageSkeleton(path.join(cpanelCore, 'private_storage'));
  fs.copyFileSync(path.join(ROOT, 'deploy/cpanel/README.md'), path.join(cpanelDir, 'README_CPANEL.md'));

  // 4. InfinityFree htdocs Self-Contained Bundle (open_basedir safe inside htdocs/)
  const infDir = path.join(OUT_ROOT, 'infinityfree-htdocs');
  const infCore = path.join(infDir, 'krr_core');
  copyTree(DIST_DIR, infDir);
  copyTree(path.join(ROOT, 'php-core/public'), infDir);
  fs.copyFileSync(path.join(ROOT, 'deploy/infinityfree/.htaccess'), path.join(infDir, '.htaccess'));
  copyTree(path.join(ROOT, 'php-core/src'), path.join(infCore, 'src'));
  copyTree(path.join(ROOT, 'php-core/database'), path.join(infCore, 'database'));
  fs.copyFileSync(path.join(ROOT, '.env.example'), path.join(infCore, '.env.example'));
  createPrivateStorageSkeleton(path.join(infCore, 'private_storage'));
  fs.copyFileSync(path.join(ROOT, 'deploy/infinityfree/README.md'), path.join(infDir, 'README_INFINITYFREE.md'));

  // 5. WordPress Theme, Core Plugin & Bridge Bundles
  const wpDir = path.join(OUT_ROOT, 'wordpress-plugin/krr-global-school');
  copyTree(path.join(ROOT, 'KRR-GLOBAL-WORDPRESS/source-code/integration-bridge/krr-global-school'), wpDir);
  copyTree(path.join(ROOT, 'KRR-GLOBAL-WORDPRESS/theme'), path.join(OUT_ROOT, 'wordpress-plugin/theme'));
  copyTree(path.join(ROOT, 'KRR-GLOBAL-WORDPRESS/plugins'), path.join(OUT_ROOT, 'wordpress-plugin/plugins'));

  // 6. Full VPS / Node.js + PHP Bundle (zero secrets or live DB data included)
  const vpsDir = path.join(OUT_ROOT, 'vps-full');
  ensureDir(vpsDir);
  for (const file of ['package.json', 'tsconfig.json', 'vite.config.ts', 'server.ts', 'index.html', 'metadata.json', '.env.example']) {
    fs.copyFileSync(path.join(ROOT, file), path.join(vpsDir, file));
  }
  copyTree(DIST_DIR, path.join(vpsDir, 'dist'));
  copyTree(path.join(ROOT, 'server'), path.join(vpsDir, 'server'));
  copyTree(path.join(ROOT, 'scripts'), path.join(vpsDir, 'scripts'));
  copyTree(path.join(ROOT, 'php-core/src'), path.join(vpsDir, 'php-core/src'));
  copyTree(path.join(ROOT, 'php-core/database'), path.join(vpsDir, 'php-core/database'));
  copyTree(path.join(ROOT, 'php-core/public'), path.join(vpsDir, 'php-core/public'));
  fs.copyFileSync(path.join(ROOT, 'php-core/composer.json'), path.join(vpsDir, 'php-core/composer.json'));
  fs.copyFileSync(path.join(ROOT, 'deploy/vps/nginx.conf'), path.join(vpsDir, 'nginx.conf'));
  createPrivateStorageSkeleton(path.join(vpsDir, 'private_storage'));

  const manifest = {
    generatedAt: new Date().toISOString(),
    packages: [
      { target: 'github', note: 'Push root repo; .github/workflows/ci.yml & .gitignore are active.' },
      { target: 'netlify', dir: 'deploy_packages/netlify-static', config: 'netlify.toml' },
      { target: 'vercel', dir: 'deploy_packages/vercel-static', config: 'vercel.json' },
      { target: 'cpanel_and_registrars', dir: 'deploy_packages/cpanel-php-bundle', guide: 'README_CPANEL.md' },
      { target: 'infinityfree', dir: 'deploy_packages/infinityfree-htdocs', guide: 'README_INFINITYFREE.md' },
      { target: 'wordpress', dir: 'deploy_packages/wordpress-plugin/krr-global-school', plugin: 'krr-global-school.php' },
      { target: 'vps', dir: 'deploy_packages/vps-full', nginx: 'nginx.conf' },
    ],
  };
  fs.writeFileSync(path.join(OUT_ROOT, 'DEPLOYMENT_MANIFEST.json'), JSON.stringify(manifest, null, 2));
  console.log('KRR GLOBAL deployment bundles packaged cleanly in deploy_packages/ (no secrets or live DB data included).');
}

main();
