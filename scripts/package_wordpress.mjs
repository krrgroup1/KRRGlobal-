import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const ROOT = process.cwd();
const WP_ROOT = path.join(ROOT, 'KRR-GLOBAL-WORDPRESS');
const SRC_ROOT = path.join(WP_ROOT, 'source-code');

function createWpZip(sourceFolder, zipOutPath) {
  fs.mkdirSync(path.dirname(zipOutPath), { recursive: true });
  const parentDir = path.dirname(sourceFolder);
  const folderName = path.basename(sourceFolder);

  const pyScript = `
import os, sys, zipfile
parent_dir, folder_name, out_zip = sys.argv[1], sys.argv[2], sys.argv[3]
base = os.path.join(parent_dir, folder_name)
with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, dirs, files in os.walk(base):
        dirs.sort()
        files.sort()
        for f in files:
            full = os.path.join(root, f)
            rel = os.path.relpath(full, parent_dir)
            zf.write(full, rel)
`;
  execFileSync('python3', ['-c', pyScript, parentDir, folderName, zipOutPath], { stdio: 'inherit' });
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function main() {
  const packages = [
    {
      name: 'KRR GLOBAL WordPress Theme',
      src: path.join(SRC_ROOT, 'theme/krr-global-theme'),
      out: path.join(WP_ROOT, 'theme/krr-global-theme.zip'),
    },
    {
      name: 'KRR GLOBAL School Management Core Plugin',
      src: path.join(SRC_ROOT, 'core-plugin/krr-global-school-management'),
      out: path.join(WP_ROOT, 'plugins/krr-global-school-management.zip'),
    },
    {
      name: 'Optional Module: Virtual Builder (Visual Page & Site Builder)',
      src: path.join(SRC_ROOT, 'modules/krr-global-virtual-builder'),
      out: path.join(WP_ROOT, 'plugins/optional-modules/krr-global-virtual-builder.zip'),
    },
    {
      name: 'Optional Module: Virtual Campus Suite',
      src: path.join(SRC_ROOT, 'modules/krr-global-virtual-campus-suite'),
      out: path.join(WP_ROOT, 'plugins/optional-modules/krr-global-virtual-campus-suite.zip'),
    },
    {
      name: 'Optional Module: Report Card Integrity Scanner',
      src: path.join(SRC_ROOT, 'modules/krr-global-report-card-scanner'),
      out: path.join(WP_ROOT, 'plugins/optional-modules/krr-global-report-card-scanner.zip'),
    },
    {
      name: 'Integration Bridge Plugin (v2.0.0)',
      src: path.join(SRC_ROOT, 'integration-bridge/krr-global-school'),
      out: path.join(WP_ROOT, 'plugins/integration-bridge/krr-global-bridge.zip'),
    },
  ];

  const lines = [
    'KRR GLOBAL WORDPRESS RELEASE PACKAGE MANIFEST',
    'Version: 2.0.0',
    `Generated: ${new Date().toISOString()}`,
    'Requires WordPress: 6.0+ | Requires PHP: 8.0+',
    '',
  ];

  for (const pkg of packages) {
    createWpZip(pkg.src, pkg.out);
    const rel = path.relative(WP_ROOT, pkg.out);
    const size = fs.statSync(pkg.out).size;
    const hash = sha256File(pkg.out);
    lines.push(`${pkg.name}`);
    lines.push(`  Archive: ${rel}`);
    lines.push(`  Bytes:   ${size}`);
    lines.push(`  SHA-256: ${hash}`);
    lines.push('');
  }

  fs.mkdirSync(path.join(WP_ROOT, 'release'), { recursive: true });
  fs.writeFileSync(path.join(WP_ROOT, 'release/package-manifest.txt'), lines.join('\n'));
  console.log('Packaged all installable WordPress Theme & Plugin ZIPs under KRR-GLOBAL-WORDPRESS/');
}

main();
