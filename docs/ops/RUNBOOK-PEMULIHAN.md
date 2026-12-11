# Runbook Pemulihan CekHarga

Langkah saat produksi (`cekharga-id.vercel.app`) terganggu. Disusun 4 Desember 2026 dari audit full stack (area 12 dan 13), setelah gangguan nyata pada hari yang sama: InsForge (backend saat itu) menjawab 504, `/api/health` produksi 503, halaman yang ter-cache tetap tampil, halaman tanpa cache lambat (16 detik), dan login admin serta Tanya AI gagal. Diperbarui 7 Desember 2026 setelah produksi pindah ke Supabase (proyek `cekharga`, ref `cmnrlcylzomortkbnrhb`).

Peringatan otomatis: workflow `Uptime produksi` (`.github/workflows/uptime.yml`) membuka issue berlabel `insiden` bila `/api/health` gagal dua kali berturut-turut, lalu menutupnya saat pulih. Jadwalnya tiap 15 menit, tetapi GitHub sering melewatinya: 7 sampai 11 Desember 2026 hanya berjalan sekitar dua kali sehari. Jangan menunggu issue itu bila ada laporan gangguan.

## 1. Tentukan sumber gangguan (5 menit pertama)

| Cek | Perintah atau tempat | Arti |
|---|---|---|
| Health aplikasi | `curl -s https://cekharga-id.vercel.app/api/health` | `backend.status: unreachable` = masalah Supabase; galat 5xx tanpa JSON = masalah Vercel atau kode |
| Status proyek Supabase | Dashboard Supabase > proyek `cekharga` | Paused = proyek dijeda (skenario A); Unhealthy = gangguan layanan |
| Status layanan Supabase | https://status.supabase.com | Gangguan region `ap-southeast-1` |
| Database | `pnpm qa:sql` (hanya baca, memakai `SUPABASE_DB_URL` di `.env.local`) | Gagal tersambung = DB tidak terjangkau |
| Deploy terakhir | Dashboard Vercel > Deployments | Gangguan mulai tepat setelah deploy = curigai kode |
| Log Vercel | Dashboard Vercel > Logs (filter Error) | Galat runtime aplikasi |
| Log Supabase | Dashboard Supabase > Logs | Galat API, Postgres, Auth, Storage |

## 2. Skenario dan tindakan

### A. Backend Supabase tidak terjangkau
1. Pastikan dari dua sumber (health aplikasi dan dashboard Supabase).
2. Bila proyek dijeda: dashboard Supabase > proyek `cekharga` > **Resume project**. Paket gratis dijeda bila aktivitas database rendah selama 7 hari; pemiliknya menerima email peringatan sekitar seminggu sebelumnya. Proyek yang dijeda hanya bisa dipulihkan dalam 90 hari. Worker per menit memanggil aplikasi dan membaca database, jadi ikut menjaga aktivitas; jangan dimatikan.
3. Bila proyek aktif tetapi tidak menjawab, cek status.supabase.com dan batas paket gratis (Dashboard > Usage), lalu tunggu atau laporkan ke dukungan Supabase.
4. Selama gangguan: halaman yang ter-cache tetap tampil; JANGAN menjalankan impor atau skrip penulis harga. Tanya AI menolak sendiri karena kuota dibaca dari DB (gagal tertutup).
5. Selama gangguan JANGAN deploy ke produksi. Deploy baru belum punya cache data, jadi halaman detail produk error 500 (kejadian 5 Des 2026). Sejak itu build produksi Vercel dibatalkan sendiri oleh `scripts/require-backend.mjs` bila backend tidak menjawab, dan deploy lama tetap tayang. Merge yang masuk saat gangguan: setelah backend pulih, buka Vercel > Deployments > deploy itu > **Redeploy**. Pintasan darurat (risiko di atas diterima): env `CEKHARGA_SKIP_BACKEND_CHECK=1` untuk satu deploy, lalu hapus.
6. Setelah pulih: jalankan `/api/cron/daily` sekali lewat dashboard Vercel (Cron Jobs > Run) bila pemeriksaan harga harian terlewat.

### B. Deploy baru merusak situs
1. Dashboard Vercel > Deployments > deploy produksi sebelumnya yang sehat > **Instant Rollback**. Tanpa build ulang, hitungan detik. Paket Hobby hanya bisa rollback ke SATU deploy sebelumnya; untuk deploy yang lebih lama pakai **Promote** (CLI: `npx vercel promote <url-deploy> --scope ardinendradewa21s-projects`), seperti 5 Des 2026. Selama rollback/promote manual aktif, merge baru ke `main` tidak otomatis tayang sampai deploy barunya dipromosikan.
2. Buat branch perbaikan dari `main`, perbaiki, uji, merge seperti biasa. Rollback dilepas otomatis saat deploy baru dipromosikan.
3. Bila deploy membawa migrasi DB, cek apakah kode lama masih cocok dengan skema baru sebelum rollback. Migrasi CekHarga selalu menambah (kolom/fungsi baru), jadi kode lama umumnya tetap jalan.
4. Jangan rollback ke deploy sebelum merge `844e5b4` (7 Des 2026), misalnya `dpl_HZDSRoHQXxSitX7zpJFGiGXSWAC6`, kecuali darurat: deploy itu memakai InsForge yang tidak menjawab, jadi hanya menampilkan data cache lama.

### C. Data terhapus atau rusak
1. Jangan menulis apa pun lagi ke tabel yang terdampak.
2. Soft delete: produk, penawaran, toko, kampanye bisa dipulihkan dengan mengosongkan `deleted_at` (admin punya tombol pulihkan untuk penawaran). `price_observations` tidak pernah dihapus.
3. Paket gratis Supabase tidak menyediakan backup otomatis. Yang bisa dipakai hanya dump yang dibuat sendiri (belum dijadwalkan, lihat §4) dan snapshot 4 Desember 2026 di folder `cekharga-penyelamatan-data-2026-12-05` (komputer PO, di luar Git), yang dimuat `scripts/ops/seed-dari-snapshot.ts`. Skrip itu meng-upsert, jadi menimpa perubahan sesudah snapshot. Jalankan hanya atas persetujuan PO.

### D. Kunci bocor
1. Secret key Supabase: Dashboard > Settings > API Keys, buat secret key **baru**, pasang di env Vercel (`SUPABASE_SECRET_KEY`) dan `.env.local`, redeploy, pastikan situs sehat, baru hapus kunci lama. Penghapusan tidak bisa dibatalkan. Bila `ADS_EVENT_SECRET` atau `AI_QUOTA_SECRET` kosong, kunci ini juga cadangannya, jadi hitungan dedupe dan kuota hari itu ikut berganti.
2. Sandi database (`SUPABASE_DB_URL`): Dashboard > Database > Settings, reset sandi, perbarui `.env.local`. Aplikasi tidak memakainya.
3. `IMPORT_WORKER_SECRET`: ganti di Vercel, redeploy, lalu perbarui Vault (SOP-DEPLOY-VERCEL §5).
4. Kunci OpenRouter: ganti di dashboard OpenRouter dan env Vercel, lalu redeploy.
5. Sandi akun QA admin: ganti dengan `scripts/ganti-sandi-admin.mjs`, lalu samakan `QA_ADMIN_PASSWORD` di `.env.local` dan secret GitHub. Kejadian 11 Desember 2026: repo GitHub ini publik, dan laporan Playwright yang diunggah saat smoke gagal memuat sandi itu. Sandi diganti, tiga artifact dihapus, dan laporan tidak lagi diunggah. Jangan mengunggah laporan, trace, atau screenshot admin sebagai artifact.

### E. Kredit OpenRouter habis
Tanya AI menampilkan galat dan formulir tanpa AI tetap jalan. Cek sisa kredit dan batas kunci di dashboard OpenRouter, isi ulang, tidak perlu redeploy.

## 3. Setelah gangguan
- Tutup issue `insiden` dengan catatan: mulai, pulih, penyebab, dampak, tindakan.
- Bila penyebabnya di kode, tambahkan tes yang menangkapnya.
- Perbarui runbook ini bila ada langkah yang kurang.

## 4. Belum tersedia (lihat `AUDIT-FULLSTACK-2026-12.md`)
- Alert email Sentry (pelacakan galatnya sudah berjalan sejak 4 Desember 2026).
- Dump database berkala ke luar Supabase dan uji restore. Dump database tidak memuat berkas Storage, jadi foto perlu disalin terpisah.
