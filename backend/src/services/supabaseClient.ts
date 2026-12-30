import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;
let forceLocalSqlite = false;

export function setForceLocalSqlite(force: boolean): void {
  forceLocalSqlite = force;
  if (force) cachedClient = null;
}

export function isSupabaseEnabled(): boolean {
  if (forceLocalSqlite) return false;
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

export function getSupabaseBucket(): string {
  return process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'exam-files';
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseEnabled()) return null;
  if (cachedClient) return cachedClient;

  const url = process.env.SUPABASE_URL!.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
  cachedClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return cachedClient;
}
