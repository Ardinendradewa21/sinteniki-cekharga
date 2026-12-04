# Audit Full Stack CekHarga (4 Desember 2026)

Audit 13 area full stack atas permintaan PO. Pemeriksaan hanya membaca: repositori pada commit `f9fe5f4`, konfigurasi Vercel dan GitHub Actions, serta katalog Postgres produksi (status RLS). Checklist ringkasnya menjadi aturan kerja di `CLAUDE.md` (bagian "Checklist full stack").

Status: **Sudah** = berjalan dan ada buktinya; **Sebagian** = ada, tetapi dengan celah yang tercatat; **Belum** = tidak ada.

| # | Area | Status | Yang sudah ada (bukti) | Celah | Tindak lanjut |
|---|---|---|---|---|---|
| 1 | Frontend | Sudah | Next 16 App Router, React 19, Tailwind v4, `motion/react`; DESIGN.md; target sentuh 44 px; pindai kontras per tiket | Belum ada pengukuran Web Vitals dari pengguna nyata | Opsional: Vercel Speed Insights |
| 2 | API & logika backend | Sudah | Server Action dan Route Handler dengan validasi zod; logika inti berupa modul murni (`src/lib/**`), 174 tes unit | Tes integrasi (`pnpm test:integration`) dan E2E penuh masih manual | Tetap manual sebelum merge |
| 3 | Database & storage | Sudah | InsForge Postgres, 38 migrasi di `migrations/`, soft delete + trigger tolak DELETE, unique constraint/upsert, bucket `product-images`, `ad-creatives`, `ad-contracts` (privat, signed URL 5 menit) | Migrasi dijalankan manual lewat CLI; tidak ada cek selisih skema produksi vs repo | Catat setiap migrasi di laporan tiket |
| 4 | Auth & izin | Sudah | InsForge Auth; `admin_users.role` (admin, sales, adops, finance, legal); `requireStaff` di server (`src/lib/auth/dal.ts`); batas laju login dan reset sandi | Tanpa 2FA untuk admin | Aktifkan bila InsForge mendukung |
| 5 | Hosting & deploy | Sebagian | Vercel region `sin1` (dekat InsForge `ap-southeast`); `main` = produksi, branch lain preview; rollback instan Vercel | Paket Vercel Hobby hanya untuk pemakaian non-komersial, padahal CekHarga menjual iklan | **Keputusan PO 4 Des 2026: naik ke Vercel Pro sebelum IO berbayar pertama tayang** |
| 6 | Cloud & compute | Sebagian | Cron Vercel harian (`/api/cron/daily`, `/api/cron/worker`), antrean `scrape_jobs` dengan klaim satu job per jenis, `after()`, `maxDuration` 300 dtk | Cron Hobby paling sering sekali sehari; job berat berjalan di fungsi serverless | Cukup untuk sekarang; pindah ke worker terjadwal bila katalog membesar |
| 7 | CI/CD & version control | Sebagian | `.github/workflows/ci.yml` (typecheck, lint, tes unit, knip) tiap push/PR; `e2e-smoke.yml` setelah deploy produksi; satu branch per tugas | Merge ke `main` langsung tanpa PR, jadi CI berjalan SETELAH kode tayang | PR wajib lulus CI (branch protection, diaktifkan PO) |
| 8 | Keamanan & RLS | Sebagian | RLS aktif di **40 dari 40** tabel `public` (terukur 4 Des 2026); akses anonim hanya lewat RPC `SECURITY DEFINER`; ekspor CSV aman dari injeksi formula; `rel="sponsored"` | Tanpa header keamanan (CSP, `frame-ancestors`, Referrer-Policy, Permissions-Policy); tanpa pemindaian celah dependensi | Header di `next.config.ts` + Dependabot |
| 9 | Rate limiting | Sebagian | Kuota AI harian di DB (`ai_consume_quota`, menolak bila ragu); batas event iklan di DB (`ad_record_events`); batas login/reset sandi | Batas login, reset sandi, form prospek, dan per menit AI disimpan di memori, jadi berlaku per instance serverless | Pindahkan ke tabel InsForge bersama |
| 10 | Caching & CDN | Sudah | `unstable_cache` bertag (16 titik), `revalidateTag` saat harga baru disimpan (aturan System Design 2), CDN Vercel, `next/image` AVIF/WebP | `unstable_cache` sudah gaya lama di Next 16 | Migrasi bertahap ke `"use cache"`, tidak mendesak |
| 11 | Load balancing & scaling | Sebagian | Skala otomatis fungsi Vercel; satu region dekat DB | Katalog dimuat utuh per instance (858 KB untuk 81 produk); sebagian state hanya di memori (batas laju, nonce tiket tulis) | Uji beban sebelum kampanye; saring di sisi DB bila produk > 500 |
| 12 | Error tracking & log | Belum | Hanya `console.error` (95 titik) dan `console.warn` (8) ke log runtime Vercel | Retensi log Hobby singkat; tidak ada peringatan otomatis | Sentry (data pribadi disaring) + alert email, setelah PO membuat akun dan memberi DSN |
| 13 | Ketersediaan & pemulihan | Sebagian | `/api/health` (200/503); riwayat harga tidak pernah dihapus; rollback instan Vercel | Tanpa pemantau uptime; jadwal backup DB dan uji restore belum terdokumentasi | Pemantau uptime ke `/api/health` + runbook pemulihan + uji restore backup |

## Urutan kerja yang disetujui PO (4 Desember 2026)

1. Error tracking dan uptime, beserta runbook pemulihan.
2. Header keamanan dan Dependabot.
3. PR wajib lewat CI sebelum merge ke `main`.
4. Rate limit di DB bersama.
5. Backup: periksa jadwal lalu uji restore ke backend branch terpisah, bukan produksi.
6. Vercel Pro sebelum iklan berbayar pertama.
