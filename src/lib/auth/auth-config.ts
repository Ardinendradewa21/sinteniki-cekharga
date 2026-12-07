import type { CookieOptions } from "@supabase/ssr";
import { z } from "zod";

/**
 * Konfigurasi auth Supabase bersama untuk `proxy.ts` dan `supabase-ssr.ts`.
 * Sengaja tanpa `server-only` karena proxy memuatnya di luar kondisi
 * react-server; isinya tidak memuat rahasia (publishable key tetap dibaca dari
 * variabel server, bukan `NEXT_PUBLIC_*`).
 */

const envSchema = z.object({
  SUPABASE_URL: z.httpUrl(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

export function readAuthEnv(): { url: string; key: string } {
  const parsed = envSchema.safeParse({
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: process.env.SUPABASE_PUBLISHABLE_KEY,
  });
  if (!parsed.success) {
    throw new Error(
      "Konfigurasi auth belum lengkap: SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY wajib diisi di .env.local."
    );
  }
  return { url: parsed.data.SUPABASE_URL, key: parsed.data.SUPABASE_PUBLISHABLE_KEY };
}

/**
 * Opsi cookie sesi. Bawaan @supabase/ssr membuat cookie terbaca JavaScript
 * agar klien browser bisa dipakai; CekHarga tidak pernah memanggil Supabase dari
 * browser, jadi token dipaksa `httpOnly` dan hanya HTTPS di produksi.
 */
export function authCookieOptions(options: CookieOptions): CookieOptions {
  return {
    ...options,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  };
}
