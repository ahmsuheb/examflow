# ExamFlow — Dual-Mode MCQ Platform (In-App + Paper Scan)

A full-stack exam platform supporting:
1. **Mode 1 — In-App Exam Taking**: Timed MCQ exams with question palette, mark-for-review, and instant grading.
2. **Mode 2 — Paper Answer Evaluation (Photo / Scan)**:
   - **Standardized OMR Sheets (`STANDARD_OMR`)**: Built-in printable OMR PDF generator (with 4 corner alignment targets, 4-digit Roll Number bubbles, and QR metadata) and perspective-warped bubble evaluation (single or batch).
   - **Arbitrary Printed Papers (`CUSTOM_PAPER`)**: Multimodal Vision AI evaluation for existing printed question papers, paired with side-by-side verification.
3. **PDF Import, Analytics & Role Auth**: Import MCQs + answer keys from PDFs, view per-question accuracy analytics, export CSV gradebooks, and separate Teacher vs. Student roles backed by **Supabase PostgreSQL + Storage**.

## Workspace Layout

- `backend/` — Node.js + TypeScript API server (`express`, `@supabase/supabase-js`, SQLite fallback, `pdfkit`, `qrcode`, `sharp`, `jsqr`, `unpdf`)
- `mobile/` — Flutter Android App (`com.examflow.app`, Campus Bento UI)
- `web/` — React + Vite + TypeScript Web App
- `supabase/schema.sql` — Postgres tables, indexes, RLS policies, and `exam-files` Storage bucket

---

## Deploying Backend 24/7 (Render or Railway)

Because database & file storage live in Supabase, `backend/` is stateless and ready to deploy via Docker:

1. Push this folder (`d:\Exam App`) to a GitHub repository.
2. **On Render**: Click **New + → Blueprint** (uses `render.yaml`), select your repo, and enter your `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (and optional `GEMINI_API_KEY`).
   **Or on Railway**: Create a new service from your GitHub repo with Root Directory `backend` (uses `backend/Dockerfile` + `backend/railway.json`) and set the same environment variables.
3. Verify your live server at `https://<your-app-domain>/api/health`.

## Building the Live Android Release APK

Once your backend is live at `https://<your-app-domain>`, bake that URL directly into the release APK so anyone who installs it connects automatically from anywhere:

```powershell
cd "d:\Exam App\mobile"
flutter build apk --release --dart-define=API_BASE_URL=https://<your-app-domain>
```

Output: `mobile/build/app/outputs/flutter-apk/app-release.apk`
