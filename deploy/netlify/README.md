# KRR GLOBAL — Netlify Deployment Guide

Netlify hosts the high-speed React/Vite frontend (`dist/`). Because Netlify static sites do not execute stateful PHP/SQLite backends natively, connect it to your KRR GLOBAL backend on cPanel, Linux VPS, or Cloud Run.

## Method 1: Deploy Directly from GitHub (Recommended)
1. Push this repository to GitHub (`.gitignore` protects `.env`, `data/*.db*`, `private_storage/*`, and `backups/`).
2. Log in to Netlify -> **Add new site** -> **Import an existing project** -> select your GitHub repository.
3. Netlify automatically reads the root `netlify.toml`:
   - Build command: `npm run build`
   - Publish directory: `dist`
4. In Netlify **Site configuration -> Environment variables**:
   - Set `VITE_API_BASE_URL=https://api.yourdomain.com` (or update `YOUR_EXTERNAL_PHP_BACKEND_DOMAIN` inside `netlify.toml` to proxy `/api/*` seamlessly over same-origin).
5. On your backend server `.env`, add your Netlify URL to `CORS_ALLOWED_ORIGINS`:
   ```env
   CORS_ALLOWED_ORIGINS="https://your-site.netlify.app,https://school.yourdomain.com"
   ```

## Method 2: Manual Drag-and-Drop Bundle
1. Run `npm run package:deployments`.
2. Upload the generated `deploy_packages/netlify-static/` folder in Netlify **Deploys -> Drag and drop your site output folder**.
