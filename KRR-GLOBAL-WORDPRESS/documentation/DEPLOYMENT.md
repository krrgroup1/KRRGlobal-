# KRR GLOBAL WordPress & Multi-Host Deployment Guide

## Supported Hosting Environments & Honest Limitations

### 1. Conventional cPanel / DirectAdmin / Plesk PHP Hosting (Recommended for WordPress)
- Full support for `krr-global-theme.zip` + `krr-global-school-management.zip` in WordPress-Native Mode.
- Ensure Apache `mod_rewrite` is enabled for `/school/{slug}/` and `/wp-json/krr-global/v1/*`.
- `.htaccess` inside `wp-content/uploads/krr-private/` blocks direct web access to proofs and documents.

### 2. Managed WordPress / Linux VPS (Nginx + PHP-FPM)
- **Important for Nginx:** Nginx does not process `.htaccess` files. Add this Nginx rule to protect private uploads:
  ```nginx
  location ~* /wp-content/uploads/krr-private/ {
      deny all;
      return 403;
  }
  ```

### 3. InfinityFree (Free Shared PHP Hosting)
- Limitations: Strict `open_basedir`, lower PHP memory/execution limits, `10 MB` max file upload, no native server cron.
- Works for lightweight WordPress installs or Integration Bridge Mode (`krr-global-bridge.zip`), subject to InfinityFree's daily inode/hit quotas.

### 4. Netlify & Vercel (Static / Edge Hosting)
- **Architectural Fact:** Netlify, GitHub Pages, and static Vercel deployments do **not** run a persistent WordPress + MySQL + PHP-FPM application.
- For Netlify/Vercel, deploy the React SPA (`deploy_packages/netlify-static` or `vercel-static`) and connect `VITE_API_BASE_URL` or WordPress Integration Bridge (`krr-global-bridge.zip`) to a separately hosted HTTPS KRR GLOBAL Node.js or PHP/cPanel backend.
