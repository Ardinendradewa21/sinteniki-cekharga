/**
 * `fetch` untuk klien backend: permintaan baca yang macet dicoba ulang sekali.
 *
 * Sejak 5 Des 2026 dipakai klien Supabase (`supabase.ts`). Riwayat di bawah
 * berasal dari InsForge dan tetap berlaku: soket keep-alive basi bisa terjadi
 * di belakang gateway mana pun. supabase-js TIDAK punya batas waktu bawaan, jadi
 * tulis juga diberi batas (`WRITE_TIMEOUT_MS`, aturan System Design 7), tanpa
 * pernah diulang.
 *
 * Backend InsForge menutup koneksi HTTP yang menganggur setelah 65 detik.
 * Fungsi Vercel yang hangat bisa memakai ulang soket yang sudah ditutup itu,
 * dan permintaan pertamanya macet sampai timeout SDK (30 detik) lalu gagal
 * tanpa dicoba ulang (SDK tidak mengulang timeout). Inilah galat produksi
 * "[katalog] gagal membaca ... Request timed out after 30000ms".
 *
 * Saran dokumentasi InsForge (Schedules: long-interval callers and
 * keep-alive): batas waktu pendek, lalu coba sekali lagi di koneksi baru.
 * Membatalkan permintaan membuang soketnya, jadi percobaan kedua membuka
 * koneksi baru.
 *
 * Hanya GET/HEAD yang diulang. Tulis (POST/PATCH/DELETE) tidak pernah diulang
 * di sini supaya tidak ada data ganda; batas waktu tulis tetap milik SDK.
 *
 * Pemutus (5 Des 2026): bila percobaan kedua di koneksi baru JUGA macet,
 * backend memang tidak menjawab (gangguan InsForge 4 Des 2026: gateway 502/504
 * dan baca macet). Tanpa pemutus, setiap permintaan menunggu 2 × 12 detik dan
 * log banjir puluhan baris "baca macet". Selama jeda, semua permintaan ke
 * InsForge langsung gagal tanpa dikirim (tidak ada data yang setengah
 * tertulis), dan cache katalog/iklan tetap menyajikan data lama. Setelah jeda
 * habis, permintaan berikutnya menjadi percobaan baru. Status pemutus hanya di
 * memori instance: ini pelindung lokal, bukan aturan yang harus sama lintas
 * instance.
 */

/** Batas per percobaan baca; dua percobaan tetap di bawah timeout SDK 30 detik. */
const READ_ATTEMPT_TIMEOUT_MS = 12_000;

/** Lama jeda setelah backend terbukti tidak menjawab. */
const BREAKER_COOLDOWN_MS = 20_000;

/**
 * Batas tulis (POST/PATCH/DELETE, termasuk RPC). Sama dengan timeout SDK
 * InsForge sebelumnya. Tulis yang terputus bisa sudah tersimpan di server, jadi
 * tidak diulang; pemanggil membaca galatnya seperti galat jaringan lain.
 */
const WRITE_TIMEOUT_MS = 30_000;

export type Breaker = { openUntil: number; now: () => number };

export function createBreaker(now: () => number = Date.now): Breaker {
  return { openUntil: 0, now };
}

/** Satu pemutus untuk klien admin dan publik: keduanya ke host yang sama. */
const sharedBreaker = createBreaker();

export function resilientFetch(
  base: typeof fetch = (input, init) => globalThis.fetch(input, init),
  attemptTimeoutMs = READ_ATTEMPT_TIMEOUT_MS,
  breaker: Breaker = sharedBreaker,
  cooldownMs = BREAKER_COOLDOWN_MS,
  writeTimeoutMs = WRITE_TIMEOUT_MS
): typeof fetch {
  return async (input, init) => {
    if (breaker.now() < breaker.openUntil) {
      throw new Error("Backend tidak menjawab; permintaan ditunda sampai jeda pemutus habis.");
    }

    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      const timeout = AbortSignal.timeout(writeTimeoutMs);
      return base(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
    }

    for (let attempt = 1; ; attempt += 1) {
      const timeout = AbortSignal.timeout(attemptTimeoutMs);
      const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
      try {
        return await base(input, { ...init, signal });
      } catch (error) {
        // Dibatalkan pemanggil (SDK) atau gagal karena hal lain: teruskan apa adanya.
        if (init?.signal?.aborted || !timeout.aborted) throw error;
        if (attempt >= 2) {
          // Satu baris log per jeda, bukan satu per permintaan yang tertahan.
          if (breaker.now() >= breaker.openUntil) {
            console.error(
              `[backend] tidak menjawab 2 × ${attemptTimeoutMs} ms; permintaan ditolak cepat selama ${cooldownMs / 1000} detik.`
            );
          }
          breaker.openUntil = breaker.now() + cooldownMs;
          throw error;
        }
        console.warn(`[backend] baca macet > ${attemptTimeoutMs} ms, dicoba ulang di koneksi baru.`);
      }
    }
  };
}
