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
3. Paket gratis Supabase tidak menyediakan backup otomatis. Cadangan dibuat sendiri dengan `scripts/cadangkan-data.mjs` (cara pakai dan pemulihan di bagian F). Memulihkan data ke produksi hanya atas persetujuan PO.

### D. Kunci bocor
1. Secret key Supabase: Dashboard > Settings > API Keys, buat secret key **baru**, pasang di env Vercel (`SUPABASE_SECRET_KEY`) dan `.env.local`, redeploy, pastikan situs sehat, baru hapus kunci lama. Penghapusan tidak bisa dibatalkan. Bila `ADS_EVENT_SECRET` atau `AI_QUOTA_SECRET` kosong, kunci ini juga cadangannya, jadi hitungan dedupe dan kuota hari itu ikut berganti.
2. Sandi database (`SUPABASE_DB_URL`): Dashboard > Database > Settings, reset sandi, perbarui `.env.local`. Aplikasi tidak memakainya.
3. `IMPORT_WORKER_SECRET`: ganti di Vercel, redeploy, lalu perbarui Vault (SOP-DEPLOY-VERCEL §5).
4. Kunci OpenRouter: ganti di dashboard OpenRouter dan env Vercel, lalu redeploy.
5. Sandi akun QA admin: ganti dengan `scripts/ganti-sandi-admin.mjs`, lalu samakan `QA_ADMIN_PASSWORD` di `.env.local` dan secret GitHub. Kejadian 11 Desember 2026: repo GitHub ini publik, dan laporan Playwright yang diunggah saat smoke gagal memuat sandi itu. Sandi diganti, tiga artifact dihapus, dan laporan tidak lagi diunggah. Jangan mengunggah laporan, trace, atau screenshot admin sebagai artifact.

### E. Kredit OpenRouter habis
Tanya AI menampilkan galat dan formulir tanpa AI tetap jalan. Cek sisa kredit dan batas kunci di dashboard OpenRouter, isi ulang, tidak perlu redeploy.

### F. Cadangan dan pemulihan penuh
Cadangan dibuat otomatis setiap hari pukul 12.00 oleh Task Scheduler di laptop PO (tugas "CekHarga cadangan harian", sejak 22 Desember 2026), lengkap dengan uji pulih. Bila laptop mati pada jam itu, tugas menyusul setelah laptop menyala dan PO masuk ke Windows.

- Hasil tiap jalan ada di `C:/laragon/www/cekharga-cadangan/log.txt`. Bila tiga percobaan gagal, berkas `CADANGAN CEKHARGA GAGAL.txt` muncul di Desktop dan hilang saat cadangan berikutnya berhasil.
- Jadwal memakai salinan skrip di `C:/laragon/www/cekharga-cadangan/alat`. Setelah `scripts/cadangkan-data.mjs` berubah, pasang ulang dengan perintah di awal `scripts/ops/jadwal-cadangan.ps1`.
- Cadangan berada di satu laptop. Bila laptop rusak atau hilang, cadangan ikut hilang, jadi salin foldernya berkala ke drive lain.

Membuat cadangan manual, misalnya sebelum migrasi (hanya membaca produksi, sekitar 15 detik), dari folder repo:

```bash
export PG_BIN=C:/laragon/bin/postgresql/postgresql/bin
node --env-file=.env.local scripts/cadangkan-data.mjs C:/laragon/www/cekharga-cadangan --uji-pulih
```

- Hasil: `database/<waktu>.dump` (30 terakhir disimpan), jumlah baris per tabel di `.json`, dan `storage/<bucket>/` (hanya berkas baru yang diunduh, tidak pernah dihapus).
- `--uji-pulih` memulihkan dump ke Postgres sementara di komputer itu dan membandingkan jumlah baris. Keluaran `uji pulih: lulus` dan kode keluar 0 berarti cadangan bisa dipakai.
- Cadangan memuat email staf dan kontak pengiklan. Jangan ditaruh di repo atau artifact GitHub (repo ini publik).
- Tidak ikut: akun login (skema `auth`), Vault, dan jadwal pg_cron.

Memulihkan ke proyek Supabase baru. Urutan ini belum pernah dijalankan di Supabase; yang sudah diuji hanya pemulihan dump ke Postgres lokal (22 Desember 2026):
1. Buat proyek kosong. Jangan memulihkan ke proyek produksi yang masih berisi data.
2. Buat ulang akun staf dengan id yang sama seperti `admin_users.user_id` di cadangan. Tanpa itu foreign key ke `auth.users` ditolak.
3. Ubah dump menjadi SQL tanpa penanda internal Supabase, lalu jalankan: `pg_restore --no-owner -f - <dump> | grep -vE 'pg_attver|FOR ROLE supabase_admin' | psql <url proyek baru>`. Tanpa saringan itu pemulihan gagal di tabel `photo_jobs`.
4. Buat tiga bucket (`product-images` dan `ad-creatives` publik, `ad-contracts` privat), lalu unggah isi folder `storage/` dengan nama yang sama.
5. `product_assets.src` dan `creatives.image_url` memuat alamat proyek lama. Ganti bagian host-nya ke proyek baru.
6. Pasang ulang job pg_cron dan isi Vault (migrasi `20261205100000`, SOP-DEPLOY-VERCEL §5), ganti env Vercel, lalu redeploy.

## 3. Setelah gangguan
- Tutup issue `insiden` dengan catatan: mulai, pulih, penyebab, dampak, tindakan.
- Bila penyebabnya di kode, tambahkan tes yang menangkapnya.
- Perbarui runbook ini bila ada langkah yang kurang.

## 4. Belum tersedia (lihat `AUDIT-FULLSTACK-2026-12.md`)
- Alert email Sentry (pelacakan galatnya sudah berjalan sejak 4 Desember 2026).
- Salinan cadangan di luar laptop PO. Jadwal harian sudah berjalan (bagian F), tetapi hasilnya hanya ada di satu komputer.
