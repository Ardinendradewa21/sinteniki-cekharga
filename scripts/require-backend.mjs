/**
 * Penjaga build produksi Vercel: batalkan build bila backend (Supabase) tidak
 * terjangkau.
 *
 * Kejadian 5 Des 2026: deploy produksi dibangun saat InsForge gangguan (gateway
 * 502/504). Build lulus, tetapi deploy baru belum punya cache data, sehingga
 * halaman detail produk error 500 untuk semua pengunjung sampai deploy lama
 * dipromosikan ulang. Build yang gagal tidak pernah menggantikan deploy yang
 * sedang tayang, jadi lebih aman menggagalkannya di awal. Penjaga yang sama
 * dipakai setelah pindah ke Supabase (proyek gratis bisa dijeda bila lama
 * tidak aktif).
 *
 * Hanya berjalan di build produksi Vercel (VERCEL_ENV=production). Build lokal,
 * CI, dan preview tidak diperiksa. Darurat (mis. memperbaiki halaman saat
 * backend masih mati dan risiko di atas sudah dipahami): isi env
 * CEKHARGA_SKIP_BACKEND_CHECK=1 di Vercel untuk satu deploy, lalu hapus lagi.
 */

const ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;
const PAUSE_MS = 5_000;

if (process.env.VERCEL_ENV !== "production") process.exit(0);

if (process.env.CEKHARGA_SKIP_BACKEND_CHECK === "1") {
  console.warn("[build] Pemeriksaan backend dilewati (CEKHARGA_SKIP_BACKEND_CHECK=1).");
  process.exit(0);
}

const base = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
if (!base || !key) {
  console.error("[build] SUPABASE_URL atau SUPABASE_PUBLISHABLE_KEY kosong; build produksi dibatalkan.");
  process.exit(1);
}

// Probe REST, bukan hanya auth: halaman katalog membaca lewat PostgREST.
const probes = [
  new URL("/auth/v1/health", base).toString(),
  new URL("/rest/v1/products?select=id&limit=1", base).toString(),
];

let last = "";
for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
  try {
    const responses = await Promise.all(
      probes.map((url) => fetch(url, { headers: { apikey: key }, signal: AbortSignal.timeout(TIMEOUT_MS) }))
    );
    const bad = responses.find((response) => !response.ok);
    if (!bad) {
      console.log("[build] Supabase menjawab (auth dan REST); build dilanjutkan.");
      process.exit(0);
    }
    last = `HTTP ${bad.status}`;
  } catch (error) {
    last = error instanceof Error ? error.message : String(error);
  }
  console.warn(`[build] Supabase belum menjawab (percobaan ${attempt}/${ATTEMPTS}: ${last}).`);
  if (attempt < ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
}

console.error(
  `[build] Supabase tidak terjangkau (${last}). Build produksi dibatalkan supaya ` +
    "deploy yang sedang tayang tetap dipakai. Ulangi deploy setelah Supabase pulih."
);
process.exit(1);
