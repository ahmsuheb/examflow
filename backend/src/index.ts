import 'dotenv/config';
import { createApp } from './app.js';
import { ensureSampleExam } from './seed.js';
import { isSupabaseEnabled } from './services/supabaseClient.js';

const PORT = Number(process.env.PORT ?? 4000);
const app = createApp();

ensureSampleExam()
  .then(() => {
    console.log(
      `Storage backend: ${isSupabaseEnabled() ? `Supabase (${process.env.SUPABASE_URL})` : 'Local SQLite'}`,
    );
  })
  .catch((err) => {
    console.error('Warning: initial seed failed:', err instanceof Error ? err.message : err);
  })
  .finally(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Exam App backend listening on http://localhost:${PORT}`);
    });
  });
