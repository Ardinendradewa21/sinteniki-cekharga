import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

import { authCookieOptions, readAuthEnv } from "@/lib/auth/auth-config";

/**
 * Proxy (Next.js 16 mengganti nama Middleware menjadi Proxy).
 *
 * Perannya SATU saja: menyegarkan cookie sesi Supabase supaya Server Component
 * melihat token yang masih berlaku saat merender (Server Component tidak boleh
 * menulis cookie sendiri).
 *
 * Yang sengaja TIDAK dilakukan di sini adalah otorisasi. Dokumentasi Next.js 16
 * menyatakan Proxy bukan tempat untuk manajemen sesi maupun otorisasi penuh,
 * dan alasannya masuk akal: Proxy berjalan di setiap rute termasuk yang
 * di-prefetch, jadi pemeriksaan ke database di sini akan mahal sekaligus
 * memberi rasa aman palsu. Gerbang sesungguhnya ada di requireAdmin() pada
 * src/lib/auth/dal.ts, yang dipanggil setiap halaman dan aksi admin.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  let env: { url: string; key: string };
  try {
    env = readAuthEnv();
  } catch {
    // Mode demo tanpa kredensial: tidak ada sesi untuk disegarkan.
    return response;
  }

  const supabase = createServerClient(env.url, env.key, {
    auth: { detectSessionInUrl: false },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(toSet, headers) {
        // Pola @supabase/ssr: tulis ke request (untuk render ini) dan response.
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) {
          response.cookies.set(name, value, authCookieOptions(options));
        }
        // Header anti-cache dari @supabase/ssr supaya respons bersesi tidak disimpan CDN.
        for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
      },
    },
  });

  // Memicu penyegaran token bila kedaluwarsa. getClaims() memverifikasi JWT
  // secara lokal (kunci publik proyek), jadi tidak ada panggilan ke Auth di
  // setiap navigasi. Hasilnya tidak dipakai untuk otorisasi (lihat requireAdmin()).
  await supabase.auth.getClaims();

  return response;
}

export const config = {
  // Hanya jalur admin yang butuh penyegaran sesi. Halaman publik tidak punya
  // sesi sama sekali, jadi menjalankan proxy di sana hanya menambah beban.
  matcher: ["/admin/:path*"],
};
