/**
 * Penjaga build produksi Vercel: batalkan build bila InsForge tidak terjangkau.
 *
 * Kejadian 5 Des 2026: deploy produksi dibangun saat InsForge gangguan (gateway
 * 502/504). Build lulus, tetapi deploy baru belum punya cache data, sehingga
 * halaman detail produk error 500 untuk semua pengunjung sampai deploy lama
 * dipromosikan ulang. Build yang gagal tidak pernah menggantikan deploy yang
 * sedang tayang, jadi lebih aman menggagalkannya di awal.
 *
 * Hanya berjalan di build produksi Vercel (VERCEL_ENV=production). Build lokal,
 * CI, dan preview tidak diperiksa. Darurat (mis. memperbaiki halaman saat
 * InsForge masih mati dan risiko di atas sudah dipahami): isi env
 * CEKHARGA_SKIP_BACKEND_CHECK=1 di Vercel untuk satu deploy, lalu hapus lagi.
 */

const ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;
const PAUSE_MS = 5_000;

if (process.env.VERCEL_ENV !== "production") process.exit(0);

if (process.env.CEKHARGA_SKIP_BACKEND_CHECK === "1") {
  console.warn("[build] Pemeriksaan InsForge dilewati (CEKHARGA_SKIP_BACKEND_CHECK=1).");
  process.exit(0);
}

const base = process.env.INSFORGE_URL;
if (!base) {
  console.error("[build] INSFORGE_URL kosong; build produksi dibatalkan.");
  process.exit(1);
}

const url = new URL("/api/health", base).toString();
let last = "";
for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.ok) {
      console.log(`[build] InsForge menjawab ${response.status}; build dilanjutkan.`);
      process.exit(0);
    }
    last = `HTTP ${response.status}`;
  } catch (error) {
    last = error instanceof Error ? error.message : String(error);
  }
  console.warn(`[build] InsForge belum menjawab (percobaan ${attempt}/${ATTEMPTS}: ${last}).`);
  if (attempt < ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
}

console.error(
  `[build] InsForge tidak terjangkau (${last}). Build produksi dibatalkan supaya ` +
    "deploy yang sedang tayang tetap dipakai. Ulangi deploy setelah InsForge pulih."
);
process.exit(1);
