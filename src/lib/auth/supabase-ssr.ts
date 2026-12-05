import "server-only";

import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

import { authCookieOptions, readAuthEnv } from "@/lib/auth/auth-config";

/**
 * Klien auth Supabase yang membawa sesi pengguna dari cookie (PRD §10).
 * Pengganti helper SSR InsForge sejak migrasi 5 Desember 2026.
 *
 * - Konfigurasi dari variabel server biasa, bukan `NEXT_PUBLIC_*`: CekHarga
 *   tidak pernah memanggil Supabase dari browser.
 * - Cookie sesi dipaksa `httpOnly` (`authCookieOptions`).
 * - Validasi sesi memakai `auth.getUser()` (bertanya ke server Auth), bukan
 *   `getSession()` yang hanya membaca cookie tanpa verifikasi.
 *
 * Di Server Component cookie tidak boleh ditulis; kegagalan itu diabaikan
 * karena `proxy.ts` sudah menyegarkan token sebelum halaman admin dirender.
 * Server Action (masuk/keluar) bisa menulis cookie, jadi sesi baru tersimpan.
 */
export async function getServerAuthClient() {
  const { url, key } = readAuthEnv();
  const cookieStore = await cookies();
  return createServerClient(url, key, {
    auth: { detectSessionInUrl: false },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(toSet) {
        try {
          for (const { name, value, options } of toSet) {
            cookieStore.set(name, value, authCookieOptions(options));
          }
        } catch {
          // Dipanggil dari Server Component: penyegaran ditangani proxy.ts.
        }
      },
    },
  });
}
