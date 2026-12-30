import fs from 'node:fs/promises';
import path from 'node:path';
import { UPLOAD_DIR } from '../db.js';
import { getSupabaseAdmin, getSupabaseBucket } from './supabaseClient.js';

function guessContentType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

/**
 * Mirrors an uploaded file from local Multer temp disk into Supabase Storage when enabled.
 * Always returns the canonical `/uploads/<filename>` relative path used by Web and Android clients.
 */
export async function persistLocalUploadToStorage(localFilePath: string, filename: string): Promise<string> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const buffer = await fs.readFile(localFilePath);
    const bucket = getSupabaseBucket();
    const objectKey = `uploads/${filename}`;
    const { error } = await supabase.storage.from(bucket).upload(objectKey, buffer, {
      contentType: guessContentType(filename),
      upsert: true,
    });
    if (error) {
      throw new Error(`Supabase Storage upload failed: ${error.message}`);
    }
  }
  return `/uploads/${filename}`;
}

export async function saveGeneratedBufferToStorage(filename: string, buffer: Buffer): Promise<string> {
  const localPath = path.join(UPLOAD_DIR, filename);
  await fs.writeFile(localPath, buffer);
  return persistLocalUploadToStorage(localPath, filename);
}

export async function loadStoredFileBuffer(
  filename: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const safeName = path.basename(filename);
  const localPath = path.join(UPLOAD_DIR, safeName);

  try {
    const buffer = await fs.readFile(localPath);
    return { buffer, contentType: guessContentType(safeName) };
  } catch {
    // Not present on local disk — fetch from Supabase Storage if configured
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  const bucket = getSupabaseBucket();
  const { data, error } = await supabase.storage.from(bucket).download(`uploads/${safeName}`);
  if (error || !data) return null;

  const buffer = Buffer.from(await data.arrayBuffer());
  // Cache locally so repeat reads are instantaneous
  await fs.writeFile(localPath, buffer).catch(() => undefined);
  return { buffer, contentType: guessContentType(safeName) };
}
