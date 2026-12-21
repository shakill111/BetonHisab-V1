# BetonHisab (বেতন হিসাব) — RMG Worker Management & Digital Pay Slip PWA

**BetonHisab** is a bilingual (**Bengali default** / **English**) Progressive Web App built for Bangladeshi Readymade Garment (RMG) workers to track daily attendance, overtime hours, allowances, holiday compensations, leave applications, verified labor laws/helplines, and export corporate A4 PDF pay slips—backed by Supabase Auth, Postgres RLS, and Storage, with seamless offline `localStorage` fallback.

---

## Core Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Framer Motion (`motion/react`), React Router DOM v7
- **Localization**: `i18next` + `react-i18next` (`bn` default, `en` secondary)
- **Backend & Security**: Supabase Auth, PostgreSQL with Row-Level Security (`supabase/migrations/*.sql`), Supabase Storage (`worker-documents`, `ads`)
- **Pay Slip PDF & Charts**: `html2canvas` + `jspdf` (fixed-width A4 print engine) & `recharts` (Admin Analytics)
- **PWA & Native Wrapper**: `vite-plugin-pwa` (Workbox offline cache) + Capacitor config (`capacitor.config.ts`)

---

## 1. Environment Variables (`.env`)

Create a `.env` file at the project root (based on `.env.example`):

```env
VITE_SUPABASE_URL="https://YOUR_PROJECT_ID.supabase.co"
VITE_SUPABASE_ANON_KEY="YOUR_SUPABASE_ANON_KEY"
```

> **Note:** When `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are empty, the app automatically runs in offline demo/local persistence mode using `localStorage` so every feature works locally without external credentials.

---

## 2. Database & Storage Setup (Supabase)

1. Open your Supabase project → **SQL Editor** → run all 7 migration files from `supabase/migrations/` in numeric order (`001` through `007`).
2. Storage buckets (`worker-documents` private bucket and `ads` public bucket) and their RLS policies are automatically provisioned by `20261210_006_documents_and_storage.sql`.
3. **Owner Admin Access**: Sign up via `/login`, then promote your owner email inside Supabase SQL Editor:
   ```sql
   update public.users
   set role = 'admin'
   where email = 'owner@yourdomain.com';
   ```
   Non-admin visitors navigating to `/secure-admin` receive a strict 404 screen (`<NotFound404Page />`).

---

## 3. Running Locally

```bash
# 1. Install dependencies
npm install

# 2. Start Vite dev server on port 3000
npm run dev

# 3. Run pure-logic unit tests (salary engine, OT calculations, date helpers, analytics)
npx --yes tsx --test src/utils/*.test.ts

# 4. TypeScript type-check & production bundle check
npm run lint
npm run build
```

---

## 4. Production Deployment

### Option A: Vercel

1. Push your repository to GitHub/GitLab/Bitbucket and import it into **Vercel**.
2. Configure build settings:
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Add Environment Variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
4. Add a `vercel.json` at project root for SPA client-side routing (`/payslip`, `/history`, `/secure-admin`, etc.):
   ```json
   {
     "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
   }
   ```

### Option B: Netlify

1. Connect the repository in **Netlify**:
   - **Build Command**: `npm run build`
   - **Publish Directory**: `dist`
2. Add `public/_redirects` containing:
   ```text
   /*    /index.html   200
   ```
3. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Site configuration → Environment variables**.

### Option C: Android / Play Store & iOS App Store via Capacitor

`capacitor.config.ts` is pre-configured with `appId: 'com.betonhisab.workerapp'`, `webDir: 'dist'`, and `@capacitor/splash-screen` (`backgroundColor: '#0B0D0E'`, centered BetonHisab `#39FF14` emblem).

#### Generating Store & Splash Assets from the `1024x1024` Logo

Source master assets live in [`assets/icon-only.png`](./assets/icon-only.png) (`1024x1024`) and [`assets/splash.png`](./assets/splash.png) (`2732x2732`):

```bash
# Option 1: Generate Android & iOS native icons + splash screens cleanly via Capacitor Assets
npx @capacitor/assets generate --iconBackgroundColor '#000000' --splashBackgroundColor '#000000'

# Option 2: Regenerate PWA manifest icons & iOS Apple Touch icons from a single logo
npx pwa-asset-generator assets/icon-only.png public/ --background "#000000" --splash-only false --favicon false

# Build & sync into native Android / iOS workspaces
npm run build
npx cap add android
npx cap sync
npx cap open android   # Build signed AAB / APK in Android Studio
```

---

## 5. Final App Store & Play Store Deployment Checklist

1. **Production Build**: Run `npm run lint && npm run build` and verify zero TypeScript/Vite errors.
2. **Deploy to Vercel**: Import repo with `vercel.json` SPA rewrites enabled and set `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY`.
3. **Verify Android PWA Install**: Visit the deployed HTTPS URL twice on Android Chrome to confirm the custom **Add to Home Screen** sheet triggers cleanly and works offline.
4. **Capacitor Native Packaging**: Run `npx cap sync` and generate a signed release **AAB/APK** inside Android Studio (or `.ipa` via `npx cap open ios` in Xcode).
5. **Public Privacy Policy**: Verify `/privacy-policy` renders publicly without authentication and link its live URL in Google Play Console and App Store Connect.

---

## 5. End-to-End Test Checklist

1. **Sign Up / Login (`/login`)**
   - Register a new worker account (or test login) → confirm incomplete profile redirects to `/onboarding`.
2. **Onboarding (`/onboarding`)**
   - Select Company, 2023 Minimum Wage Grade (or enter custom Base Salary / OT Rate), Name & Join Date → submit and confirm redirect to `/` Dashboard.
3. **Mark Attendance & Holiday Compensation (`/`, `/history`)**
   - Open Quick Log (`+` FAB or Today Attendance card) → mark `Present`, `Holiday Adjustment`, or leave status → confirm Dashboard Holiday Compensation bar increments (`1 out of 2 completed`) and `/history` calendar updates.
4. **Log Overtime & Allowances (`/`, `/history`)**
   - Log OT hours, Snack Bill (`৳40`), and Night Bill (`৳100`) → confirm Dashboard OT Taka total and Recent Logs update immediately.
5. **Apply Leave (`/leaves` or History Leave link)**
   - Submit Casual / Sick / Annual / Maternity leave → confirm status badge and validation (end date ≥ start date).
6. **Generate & Download Digital Pay Slip (`/payslip`)**
   - Open current month card → adjust Target Bonus / Advance / Festival Bonus → click **Generate & Lock Slip** → click **Download PDF** and verify clean A4 PDF output with crisp borders, green highlights, and full text on mobile screens.
7. **Profile, Document Wallet & Language Toggle (`/profile`)**
   - Inspect Digital ID card, upload/remove a document, toggle Bengali ↔ English, and confirm UI switches language live.
8. **Information Hub (`/info`)**
   - Switch between Helplines, Labor Laws accordion, and 2023 Wage Board breakdown.
9. **Hidden Admin Console (`/secure-admin`)**
   - Confirm regular workers see a 404 screen at `/secure-admin`.
   - Log in as `admin` → verify Recharts KPI analytics, User search/ban/pagination, Ad CRUD reflecting in user app slots, and Company/Grade management.
