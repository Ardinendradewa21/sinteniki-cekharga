# SOP Deploy CekHarga ke Vercel (PB-01)

Disusun 15 Oktober 2026. Berlaku untuk repo `Ardinendradewa21/sinteniki-cekharga` (Next.js 16, pnpm, Supabase). Rujukan: dokumentasi Vercel (Cron Jobs, Functions duration, Deployment Protection), 15 Oktober 2026. Bagian backend diperbarui 7 Desember 2026 setelah pindah dari InsForge ke Supabase (`docs/ops/MIGRASI-SUPABASE.md`).

`pnpm build` lokal lulus pada 15 Oktober 2026 (88 halaman, semua rute admin ikut ter-build).

## 1. Kenapa halaman admin "tidak ikut ter-deploy"

Halaman admin (`src/app/admin/**`) ada di kode yang sama dengan situs publik dan selalu ikut di-build. Kalau admin tidak muncul atau error di Vercel, penyebabnya salah satu dari tiga hal ini. Keadaan per 15 Oktober 2026:

| Penyebab | Keadaan sekarang |
| --- | --- |
| **Proyek Vercel tersambung ke repo lain** | Proyek `cekharga-frontend` tersambung ke repo lama `Ardinendradewa21/cekharga-frontend`, bukan `sinteniki-cekharga`. Deploy terakhirnya 9 Maret 2026. Kode CekHarga yang sekarang, termasuk admin, **belum pernah ter-deploy**. |
| **Kode belum di-push ke branch `main` di GitHub** | Vercel hanya mem-build kode yang ada di GitHub. `main` lokal lebih maju 12 commit dari `origin/main`, ditambah rantai branch Sprint 1 yang belum di-merge. Production selalu dibangun dari `main` di GitHub. |
| **Variabel lingkungan admin belum diisi** | Situs publik dan login admin butuh `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, dan `SUPABASE_SECRET_KEY`. Tanpa ketiganya build gagal (terjadi pada preview 5 Desember 2026). |

Ada juga perlindungan bawaan Vercel (Deployment Protection "Standard"): semua URL **kecuali domain production** meminta login akun Vercel. Ini termasuk URL preview (`…-git-<branch>-….vercel.app`) dan URL per deploy (`<proyek>-<hash>-….vercel.app`). Akibatnya, orang lain yang membuka admin lewat URL itu melihat halaman login Vercel, bukan login CekHarga. Pakai domain production (mis. `<proyek>.vercel.app`) untuk admin, cron, dan worker.

## 2. Sekali saja: sambungkan repo yang benar

1. Pastikan semua perubahan yang mau dirilis sudah di-merge ke `main` lalu di-push:
   ```
   git checkout main
   git merge --ff-only <branch-terakhir>
   git push origin main
   ```
2. Di Vercel: **Add New → Project → Import** `Ardinendradewa21/sinteniki-cekharga`.
   - Framework: Next.js (terdeteksi otomatis).
   - Install/Build: biarkan default. Vercel membaca `packageManager: pnpm@11.24.0` dan menjalankan `pnpm run build`. Untuk produksi, `scripts/require-backend.mjs` lebih dulu memeriksa Supabase dan membatalkan build bila tidak menjawab.
   - Root Directory: `./`.
   - Production Branch: `main` (Settings → Git).
3. Isi variabel lingkungan (§3) **sebelum** deploy pertama. Perubahan variabel baru berlaku setelah **Redeploy**. Ada dua nilai yang dibaca saat build: `next.config.ts` membaca `SUPABASE_URL` untuk izin domain foto, dan `robots.txt` dibuat statis dari `SITE_URL`.
4. Proyek lama `cekharga-frontend` biarkan dulu sebagai arsip. Hapus hanya setelah yang baru berjalan.

Alternatif: di proyek lama, buka Settings → Git → Disconnect, lalu Connect ke `sinteniki-cekharga`. Cara ini mempertahankan domain `cekharga-frontend.vercel.app`, tetapi riwayat deploy lama tercampur.

## 3. Variabel lingkungan

Isi di Settings → Environment Variables. Nilai diambil dari `.env.local`, atau untuk kunci Supabase dari Dashboard Supabase > Settings > API Keys. `SUPABASE_DB_URL` hanya untuk skrip lokal, jangan diisi di Vercel. Tandai kunci rahasia sebagai **Sensitive**.

| Variabel | Production | Preview | Catatan |
| --- | --- | --- | --- |
| `CEKHARGA_DATA_SOURCE` | `live` | `live` | Tanpa ini situs memakai data demo |
| `SUPABASE_URL` | wajib | wajib | |
| `SUPABASE_SECRET_KEY` | wajib | wajib | Sensitive, `sb_secret_...`, melewati RLS |
| `SUPABASE_PUBLISHABLE_KEY` | wajib | wajib | `sb_publishable_...`, untuk katalog publik dan **login admin** |
| `CRON_SECRET` | wajib | – | String acak panjang. Dipakai cron Vercel `/api/cron/daily` (06.00 WIB) |
| `IMPORT_WORKER_SECRET` | wajib | – | String acak panjang. Harus sama dengan Vault `cekharga_worker_secret` di Supabase (§5) |
| `YOUTUBE_API_KEY` | wajib untuk ulasan | – | YouTube Data API v3, dibatasi ke API itu saja (PB-40, `SOP-ULASAN-YOUTUBE.md`) |
| `SITE_URL` | URL production, mis. `https://cekharga-xxx.vercel.app` | **kosong** | Kosong = robots.txt menolak crawler, supaya preview tidak terindeks |
| `OPENROUTER_API_KEY` | opsional | opsional | Tanpa ini kotak cerita bebas Tanya AI disembunyikan |
| `AI_QUOTA_SECRET` | disarankan | disarankan | String acak |
| `ADS_EVENT_SECRET`, `ADS_CRON_SECRET` | opsional | – | Modul iklan sedang ditahan (PB-10) |
| `CEKHARGA_AD_PREVIEW` | **kosong** | opsional | Jangan aktif di production |

Membuat string acak:
```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 4. Setiap kali rilis

1. Jalankan pemeriksaan di lokal: `npx tsc --noEmit`, `pnpm -s lint`, `pnpm test:import`, `pnpm test:catalog`, `pnpm build`.
2. Merge ke `main` lalu `git push origin main`. Vercel otomatis mem-build production.
3. Branch lain yang di-push menjadi **Preview**, bukan production. Kalau perubahan admin "tidak muncul", cek dulu apakah commit-nya sudah di `main` di GitHub (`git log origin/main -1`).
4. Pantau build di Vercel → Deployments. Build gagal berarti production tetap memakai versi sebelumnya.
5. Migrasi database tidak ikut deploy. Jalankan sebelum push bila rilis membawa migrasi baru:
   ```
   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 --single-transaction -f migrations/<nama-file.sql>
   ```
   Lalu catat versinya di `supabase_migrations.schema_migrations`, supaya riwayat di database sama dengan folder `migrations/`. `SUPABASE_DB_URL` ada di `.env.local`; jangan menempelkan nilainya di chat atau log.

## 5. Setelah deploy pertama

1. Ganti `SITE_URL` dengan domain production yang sebenarnya, lalu Redeploy.
2. Aktifkan worker impor per menit. Paket Hobby Vercel hanya mengizinkan cron harian, jadi jadwal per menit ada di Supabase: job pg_cron `cekharga-import-worker` (migrasi `20261205100000`). Job itu tidak memanggil apa pun sampai dua secret Vault diisi. Untuk proyek produksi keduanya sudah diisi 7 Desember 2026; langkah di bawah dipakai saat membuat proyek baru atau mengganti nilainya.
   1. Di Dashboard Supabase > SQL Editor, isi dengan nilai yang **sama** dengan `IMPORT_WORKER_SECRET` di Vercel:
      ```sql
      select vault.create_secret('https://<domain-production>/api/admin/import/worker', 'cekharga_worker_url');
      select vault.create_secret('<nilai IMPORT_WORKER_SECRET>', 'cekharga_worker_secret');
      ```
      Mengganti nilai yang sudah ada: `select vault.update_secret((select id from vault.secrets where name = 'cekharga_worker_secret'), '<nilai baru>');`
   2. Tunggu dua menit, lalu cek jawabannya. `status_code` harus 200, bukan 401. Status `succeeded` di `cron.job_run_details` hanya berarti permintaan terkirim, bukan diterima aplikasi.
      ```sql
      select status_code, error_msg, created from net._http_response order by created desc limit 5;
      ```
   3. Menghentikan worker: `select cron.unschedule('cekharga-import-worker');`
3. Cron sudah diatur di `vercel.json`: `/api/cron/daily` (`0 23 * * *`, pemeriksaan harga dan perawatan) dan `/api/cron/worker` (`0 1 * * *` dan `0 3 * * *`, menerapkan batch yang antre; ditambahkan 17 Oktober 2026 agar batch harga tetap diterapkan walau worker per menit belum aktif). Untuk cron harian: Di paket Hobby, Vercel menjalankannya kapan saja dalam jam itu, yaitu **06.00–06.59 WIB**. Vercel mengirim header `Authorization: Bearer <CRON_SECRET>` otomatis. Cek di Settings → Cron Jobs.
4. Region fungsi diatur `sin1` (Singapura) di `vercel.json`, satu region dengan database Supabase (`ap-southeast-1`) dan pengguna di Indonesia. Bawaan Vercel adalah `iad1` (Washington); dengan region itu setiap query yang tidak kena cache menyeberangi Pasifik bolak-balik. Paket Hobby hanya boleh satu region.
5. Batas durasi fungsi Hobby (dengan Fluid compute bawaan) adalah 300 detik. Rute berat CekHarga memakai `maxDuration = 60`, jadi masih di bawah batas.

## 6. Checklist verifikasi

- [ ] `https://<domain>/api/health` menjawab sehat.
- [ ] `https://<domain>/` tampil dengan data live (tanpa label "Data demo").
- [ ] `https://<domain>/admin/login` tampil, login berhasil, dan menu Dashboard, Kelola produk, Impor data terbuka.
- [ ] Unggah CSV kecil di Impor data sampai pratinjau. Batch selesai diterapkan, tidak macet di "Sedang diterapkan".
- [ ] `https://<domain>/robots.txt` mengizinkan crawler di production dan menolak di preview.
- [ ] Hari berikutnya: Vercel → Cron Jobs menunjukkan `/api/cron/daily` sukses, dan dasbor admin menunjukkan harga segar bertambah.
- [ ] Supabase: `net._http_response` mencatat panggilan worker impor berstatus 200, bukan 401.
