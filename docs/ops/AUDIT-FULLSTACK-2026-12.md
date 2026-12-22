# Audit Full Stack CekHarga (4 Desember 2026)

Audit 13 area full stack atas permintaan PO. Pemeriksaan hanya membaca: repositori pada commit `f9fe5f4`, konfigurasi Vercel dan GitHub Actions, serta katalog Postgres produksi (status RLS). Checklist ringkasnya menjadi aturan kerja di `CLAUDE.md` (bagian "Checklist full stack").

Diperbarui 7 Desember 2026: backend produksi pindah dari InsForge ke Supabase (merge `844e5b4`, `MIGRASI-SUPABASE.md`). Baris 3, 4, 5, 6, 7, 8, 9, dan 13 disesuaikan.

Diperbarui 11 Desember 2026: audit empat hari setelah pindah. Baris 3, 7, 8, dan 13 disesuaikan.

Diperbarui 14 Desember 2026: foto produk dipulihkan dari cache, Next 16.4.6 (celah keamanan). Baris 3 dan 8 disesuaikan.

Status: **Sudah** = berjalan dan ada buktinya; **Sebagian** = ada, tetapi dengan celah yang tercatat; **Belum** = tidak ada.

| # | Area | Status | Yang sudah ada (bukti) | Celah | Tindak lanjut |
|---|---|---|---|---|---|
| 1 | Frontend | Sudah | Next 16 App Router, React 19, Tailwind v4, `motion/react`; DESIGN.md; target sentuh 44 px; pindai kontras per tiket | Belum ada pengukuran Web Vitals dari pengguna nyata | Opsional: Vercel Speed Insights |
| 2 | API & logika backend | Sudah | Server Action dan Route Handler dengan validasi zod; logika inti berupa modul murni (`src/lib/**`), 175 tes unit | Tes integrasi (`pnpm test:integration`) dan E2E penuh masih manual | Tetap manual sebelum merge |
| 3 | Database & storage | Sudah | Supabase Postgres 17, 44 migrasi di `migrations/`, log pg_cron dibersihkan tiap hari (simpan 7 hari), soft delete + trigger tolak DELETE, unique constraint/upsert, bucket `product-images`, `ad-creatives`, `ad-contracts` (privat, signed URL 5 menit) | Migrasi dijalankan manual lewat psql; tidak ada cek selisih skema produksi vs repo; data lama diselamatkan tanpa InsForge (22 Des 2026: riwayat harga, foto galeri, dan 35 produk draft; rincian dan yang hilang di `MIGRASI-SUPABASE.md`), video YouTube terisi ulang dari sinkronisasi harian, dan data iklan yang hilang hanya kampanye uji internal | Catat setiap migrasi di laporan tiket |
| 4 | Auth & izin | Sudah | Supabase Auth (`@supabase/ssr`, cookie httpOnly); `admin_users.role` (admin, sales, adops, finance, legal); `requireStaff` di server (`src/lib/auth/dal.ts`); batas laju login; reset sandi hanya lewat skrip pengelola | Tanpa 2FA untuk admin | Supabase Auth mendukung MFA; kerjakan bila PO setuju |
| 5 | Hosting & deploy | Sebagian | Vercel region `sin1` (satu region dengan Supabase `ap-southeast-1`); `main` = produksi, branch lain preview; rollback instan Vercel | Paket Vercel Hobby hanya untuk pemakaian non-komersial, padahal CekHarga menjual iklan | **Keputusan PO 4 Des 2026: naik ke Vercel Pro sebelum IO berbayar pertama tayang** |
| 6 | Cloud & compute | Sebagian | Cron Vercel harian (`/api/cron/daily`, `/api/cron/worker`), antrean `scrape_jobs` dengan klaim satu job per jenis, `after()`, `maxDuration` 300 dtk; job pg_cron per menit `cekharga-import-worker` di Supabase (aktif sejak 7 Des 2026, jawaban 200 di `net._http_response`) | Job berat berjalan di fungsi serverless; belum ada peringatan bila worker per menit ditolak (401) | Cek `net._http_response` setelah mengganti `IMPORT_WORKER_SECRET` |
| 7 | CI/CD & version control | Sebagian | `.github/workflows/ci.yml` (typecheck, lint, tes unit, knip) tiap push/PR; `e2e-smoke.yml` setelah deploy produksi (sejak 7 Des 2026 tidak lagi dibatalkan deploy preview); satu branch per tugas | Merge ke `main` langsung tanpa PR, jadi CI berjalan SETELAH kode tayang | PR wajib lulus CI (branch protection, diaktifkan PO) |
| 8 | Keamanan & RLS | Sudah | RLS aktif di **40 dari 40** tabel `public` (terukur lagi di Supabase 5 Des 2026); anon tanpa hak tulis, hanya membaca katalog terbit lewat RLS dan 3 RPC iklan `SECURITY DEFINER`; ekspor CSV aman dari injeksi formula; `rel="sponsored"`; header keamanan di `next.config.ts` (CSP dasar ditegakkan, daftar izin sumber masih report-only); Dependabot; 14 Des 2026 Next 16.4.6 dan pembaruan minor/patch: `pnpm audit --prod` dari 77 celah (5 kritis) menjadi 1 (`ws` milik klien Realtime OpenAI, tidak dipakai) | CSP daftar izin belum ditegakkan; repo GitHub berstatus publik (11 Des 2026: sandi akun QA sempat terbaca dari artifact CI, sudah diganti, lihat runbook §2.D) | Tegakkan CSP setelah konsol bersih dan AdSense teruji; PO memutuskan repo publik atau privat |
| 9 | Rate limiting | Sebagian | Kuota AI harian di DB (`ai_consume_quota`, menolak bila ragu); batas event iklan di DB (`ad_record_events`); batas login | Batas login, form prospek, dan per menit AI disimpan di memori, jadi berlaku per instance serverless | Pindahkan ke tabel Supabase bersama |
| 10 | Caching & CDN | Sudah | `unstable_cache` bertag (16 titik), `revalidateTag` saat harga baru disimpan (aturan System Design 2), CDN Vercel, `next/image` AVIF/WebP dengan cache 31 hari (5 Des 2026; URL storage tidak pernah berganti isi) | `unstable_cache` sudah gaya lama di Next 16 | Migrasi bertahap ke `"use cache"`, tidak mendesak |
| 11 | Load balancing & scaling | Sebagian | Skala otomatis fungsi Vercel; satu region dekat DB | Katalog dimuat utuh per instance (858 KB untuk 81 produk); sebagian state hanya di memori (batas laju, nonce tiket tulis) | Uji beban sebelum kampanye; saring di sisi DB bila produk > 500 |
| 12 | Error tracking & log | Sudah | Sentry klien, server, edge (4 Des 2026; tanpa cookie, IP, data pengguna, isi pesan; tunnel dimatikan); `console.error`/`console.warn` ke log runtime Vercel | Retensi log Hobby singkat (±30 menit) | Atur alert email di Sentry |
| 13 | Ketersediaan & pemulihan | Sebagian | `/api/health` (200/503); pemantau uptime GitHub Actions (dijadwalkan tiap 15 menit, terukur hanya sekitar dua kali sehari); `docs/ops/RUNBOOK-PEMULIHAN.md`; riwayat harga tidak pernah dihapus; rollback instan Vercel; cache katalog/iklan menyajikan data lama saat backend gagal; pemutus di `resilient-fetch.ts` (5 Des 2026) menolak cepat permintaan ke backend selama 20 detik setelah dua baca macet berturut-turut, dan tulis dibatalkan setelah 30 detik; build produksi Vercel dibatalkan bila Supabase tidak menjawab (`scripts/require-backend.mjs`, 5 Des 2026, setelah deploy saat gangguan membuat detail produk 500) | Supabase paket gratis: tanpa backup otomatis, dan proyek dijeda bila aktivitas rendah 7 hari (worker per menit ikut menjaga aktivitas); gangguan bisa terlambat diketahui karena pemantau jarang berjalan; penutupan InsForge menunjukkan risikonya: tanpa cadangan, data hanya bisa dikumpulkan ulang dari cache dan sumber asli | `scripts/cadangkan-data.mjs` mencadangkan database dan foto ke luar Supabase dan menguji pemulihannya (lulus 22 Des 2026, 41 tabel); jadwal otomatisnya belum dipasang. Backup harian ada di paket Pro |

## Urutan kerja yang disetujui PO (4 Desember 2026)

1. Error tracking dan uptime, beserta runbook pemulihan.
2. Header keamanan dan Dependabot.
3. PR wajib lewat CI sebelum merge ke `main`.
4. Rate limit di DB bersama.
5. Backup: periksa jadwal lalu uji restore ke backend branch terpisah, bukan produksi.
6. Vercel Pro sebelum iklan berbayar pertama.
