import "server-only";

import { hasBackendCredentials } from "@/lib/backend/supabase";

/**
 * Pemeriksaan kesehatan backend (PRD §13: "health check aman").
 *
 * "Aman" di sini berarti dua hal sekaligus:
 *
 * - Aman bagi operator: hasilnya cukup spesifik untuk membedakan "belum
 *   dikonfigurasi", "tidak bisa dihubungi", dan "siap", sehingga saat live mode
 *   gagal, penyebabnya langsung kelihatan tanpa membuka log.
 * - Aman bagi publik: tidak pernah mengembalikan URL backend, versi backend,
 *   nama tabel, kunci, atau pesan error mentah. Detail semacam itu memudahkan
 *   penyerang memetakan sistem, dan tidak berguna bagi pengunjung situs.
 *
 * Dua probe Supabase yang dipakai, dan keduanya memang perlu:
 * - `/auth/v1/health` membuktikan gateway dan layanan proyek hidup (proyek
 *   gratis yang dijeda juga gagal di sini).
 * - `HEAD /rest/v1/<tabel>?limit=0` per tabel katalog, dengan secret key,
 *   membuktikan kunci kita masih berlaku dan tabelnya ada. Layanan bisa saja
 *   hidup sementara kunci sudah dirotasi; probe pertama saja tidak menangkap itu.
 */

/** Tabel yang harus ada sebelum mode live bisa menyajikan katalog (dibuat di BE-1). */
const REQUIRED_CATALOG_TABLES = [
  "products",
  "variants",
  "product_assets",
  "review_summaries",
  "offers",
  "price_observations",
  "price_checks",
] as const;

const PROBE_TIMEOUT_MS = 5000;

type BackendHealth =
  | { status: "not-configured" }
  | { status: "unreachable"; reason: string }
  | {
      status: "reachable";
      /** Skema katalog sudah ada dan siap dipakai mode live. */
      catalogSchemaReady: boolean;
      /** Tabel katalog yang belum ada. Kosong berarti siap. */
      missingTables: string[];
    };

/** Ringkasan kegagalan yang aman ditampilkan: tanpa URL, kunci, atau stack. */
function safeReason(error: unknown): string {
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return `Tidak ada jawaban dalam ${PROBE_TIMEOUT_MS / 1000} detik`;
  }
  if (error instanceof Error && error.name === "AbortError") {
    return `Tidak ada jawaban dalam ${PROBE_TIMEOUT_MS / 1000} detik`;
  }
  return "Backend tidak dapat dihubungi";
}

export async function checkBackendHealth(): Promise<BackendHealth> {
  if (!hasBackendCredentials()) {
    return { status: "not-configured" };
  }

  const baseUrl = process.env.SUPABASE_URL!;
  // Secret key dikirim di header `apikey` (bukan JWT, jadi bukan Bearer).
  const probe = (path: string, method: "GET" | "HEAD") =>
    fetch(`${baseUrl}${path}`, {
      method,
      headers: { apikey: process.env.SUPABASE_SECRET_KEY! },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      // Health check harus selalu menggambarkan keadaan sekarang.
      cache: "no-store",
    });

  try {
    const serviceResponse = await probe("/auth/v1/health", "GET");

    if (!serviceResponse.ok) {
      return {
        status: "unreachable",
        reason: `Layanan menjawab dengan status ${serviceResponse.status}`,
      };
    }

    const tableResponses = await Promise.all(
      REQUIRED_CATALOG_TABLES.map(async (table) => ({
        table,
        status: (await probe(`/rest/v1/${table}?select=*&limit=0`, "HEAD")).status,
      }))
    );

    if (tableResponses.some((r) => r.status === 401 || r.status === 403)) {
      return {
        status: "unreachable",
        reason: "Kredensial ditolak backend. Periksa SUPABASE_SECRET_KEY.",
      };
    }

    // 404 = tabel belum ada (PGRST205); status lain di luar 2xx = database bermasalah.
    const failed = tableResponses.find((r) => r.status !== 404 && (r.status < 200 || r.status > 299));
    if (failed) {
      return {
        status: "unreachable",
        reason: `Database menjawab dengan status ${failed.status}`,
      };
    }

    const missingTables = tableResponses.filter((r) => r.status === 404).map((r) => r.table);

    return {
      status: "reachable",
      catalogSchemaReady: missingTables.length === 0,
      missingTables,
    };
  } catch (error) {
    return { status: "unreachable", reason: safeReason(error) };
  }
}
