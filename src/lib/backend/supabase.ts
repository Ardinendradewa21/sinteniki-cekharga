import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { resilientFetch } from "@/lib/backend/resilient-fetch";

/**
 * Klien Supabase sisi server (PRD §9 dan §10). Pengganti klien InsForge sejak
 * migrasi 5 Desember 2026 (docs/ops/MIGRASI-SUPABASE.md).
 *
 * Keputusan yang dikunci di sini sama dengan klien lama:
 *
 * 1. `import "server-only"`. `SUPABASE_SECRET_KEY` setara service_role dan
 *    melewati RLS; kalau modul ini ter-import dari Client Component, build harus
 *    gagal, bukan diam-diam mengirim kunci ke browser.
 *
 * 2. Tidak ada variabel ber-prefix `NEXT_PUBLIC`. Seluruh baca/tulis data
 *    CekHarga terjadi di server, jadi browser tidak butuh kredensial apa pun.
 *
 * 3. Validasi environment memakai Zod dan MALAS (saat klien pertama dipakai),
 *    supaya mode demo tetap jalan tanpa kredensial.
 *
 * 4. Sesi tidak disimpan dan token tidak diperbarui otomatis: kedua klien ini
 *    tidak pernah mewakili pengguna. Sesi pengguna ditangani terpisah di
 *    `src/lib/auth/supabase-ssr.ts`.
 *
 * Kegagalan konfigurasi tidak disembunyikan: PRD §9 melarang fallback diam-diam
 * ke fixture.
 */

const adminEnvSchema = z.object({
  SUPABASE_URL: z.httpUrl().describe("URL proyek, mis. https://<ref>.supabase.co"),
  SUPABASE_SECRET_KEY: z
    .string()
    .min(1)
    .describe("Secret key (sb_secret_...). Setara service_role, server-only."),
});

const publicEnvSchema = z.object({
  SUPABASE_URL: z.httpUrl(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1).describe("Publishable key (sb_publishable_...)."),
});

const serverAuth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

function missingVars(error: z.ZodError): string {
  return error.issues.map((issue) => issue.path.join(".")).join(", ");
}

let cachedAdmin: SupabaseClient | null = null;

/**
 * Klien admin (secret key), dibuat sekali lalu dipakai ulang. Melewati RLS:
 * pemanggil wajib sudah memeriksa hak akses (`requireStaff`) bila datanya
 * berasal dari aksi pengguna.
 */
export function getAdminClient(): SupabaseClient {
  if (cachedAdmin) return cachedAdmin;

  const parsed = adminEnvSchema.safeParse({
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
  });
  if (!parsed.success) {
    throw new Error(
      `Konfigurasi Supabase belum lengkap (${missingVars(parsed.error)}). ` +
        "Salin .env.example menjadi .env.local lalu isi SUPABASE_URL dan " +
        "SUPABASE_SECRET_KEY dari Supabase Dashboard > Project Settings > API Keys. " +
        "Selama belum siap, jalankan dengan CEKHARGA_DATA_SOURCE=demo."
    );
  }

  cachedAdmin = createClient(parsed.data.SUPABASE_URL, parsed.data.SUPABASE_SECRET_KEY, {
    auth: serverAuth,
    // Baca yang macet dicoba ulang sekali; tulis tidak pernah (resilient-fetch.ts).
    global: { fetch: resilientFetch() },
  });
  return cachedAdmin;
}

let cachedPublic: SupabaseClient | null = null;

/**
 * Klien baca publik (publishable key), tetap hanya di server.
 *
 * Dipakai jalur katalog publik supaya "draft tidak terbaca publik" ditegakkan
 * RLS di database, bukan hanya oleh filter aplikasi. Peran anon tidak punya hak
 * tulis apa pun (migrasi 20261205090000 dan 20261205090200).
 */
export function getPublicClient(): SupabaseClient {
  if (cachedPublic) return cachedPublic;

  const parsed = publicEnvSchema.safeParse({
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
  });
  if (!parsed.success) {
    throw new Error(
      `Konfigurasi Supabase publik belum lengkap (${missingVars(parsed.error)}). ` +
        "Isi SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY di .env.local."
    );
  }

  cachedPublic = createClient(parsed.data.SUPABASE_URL, parsed.data.SUPABASE_PUBLISHABLE_KEY, {
    auth: serverAuth,
    global: { fetch: resilientFetch() },
  });
  return cachedPublic;
}

/**
 * Apakah kredensial backend tersedia di environment. Hanya memeriksa
 * keberadaan, tidak pernah mengembalikan nilainya.
 */
export function hasBackendCredentials(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
}
