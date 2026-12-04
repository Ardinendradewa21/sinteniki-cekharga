# Runbook Pemulihan CekHarga

Langkah saat produksi (`cekharga-id.vercel.app`) terganggu. Disusun 4 Desember 2026 dari audit full stack (area 12 dan 13), setelah gangguan nyata pada hari yang sama: InsForge menjawab 504, `/api/health` produksi 503, halaman yang ter-cache tetap tampil, halaman tanpa cache lambat (16 detik), dan login admin serta Tanya AI gagal.

Peringatan otomatis: workflow `Uptime produksi` (`.github/workflows/uptime.yml`) membuka issue berlabel `insiden` bila `/api/health` gagal dua kali berturut-turut, lalu menutupnya saat pulih.

## 1. Tentukan sumber gangguan (5 menit pertama)

| Cek | Perintah atau tempat | Arti |
|---|---|---|
| Health aplikasi | `curl -s https://cekharga-id.vercel.app/api/health` | `backend.status: unreachable` = masalah InsForge; galat 5xx tanpa JSON = masalah Vercel atau kode |
| InsForge langsung | `curl -s -o /dev/null -w "%{http_code}" https://5bwufb5f.ap-southeast.insforge.app/api/health` | 504/502 = backend InsForge terganggu |
| Database | `npx -y @insforge/cli db query "select 1"` | Gagal = DB tidak terjangkau |
| Deploy terakhir | Dashboard Vercel > Deployments | Gangguan mulai tepat setelah deploy = curigai kode |
| Log Vercel | Dashboard Vercel > Logs (filter Error) | Galat runtime aplikasi |
| Log InsForge | `npx -y @insforge/cli diagnose` dan `npx -y @insforge/cli diagnose logs` (butuh `npx -y @insforge/cli login`) | Status dan galat backend |

## 2. Skenario dan tindakan

### A. Backend InsForge tidak terjangkau (504/502)
1. Pastikan dari dua sumber (health aplikasi dan InsForge langsung).
2. Cek status proyek: `npx -y @insforge/cli projects get`. Bila proyek ter-pause, `npx -y @insforge/cli projects restore`.
3. Bila tidak ada tindakan dari sisi kita, laporkan ke InsForge: `npx -y @insforge/cli feedback --type bug --component backend --area db --severity blocker ...` atau kanal dukungan InsForge.
4. Selama gangguan: halaman yang ter-cache tetap tampil; JANGAN menjalankan impor atau skrip penulis harga. Tanya AI menolak sendiri karena kuota dibaca dari DB (gagal tertutup).
5. Selama gangguan JANGAN deploy ke produksi. Deploy baru belum punya cache data, jadi halaman detail produk error 500 (kejadian 5 Des 2026). Sejak itu build produksi Vercel dibatalkan sendiri oleh `scripts/require-backend.mjs` bila InsForge tidak menjawab, dan deploy lama tetap tayang. Merge yang masuk saat gangguan: setelah InsForge pulih, buka Vercel > Deployments > deploy itu > **Redeploy**. Pintasan darurat (risiko di atas diterima): env `CEKHARGA_SKIP_BACKEND_CHECK=1` untuk satu deploy, lalu hapus.
6. Setelah pulih: jalankan `/api/cron/daily` sekali lewat dashboard Vercel (Cron Jobs > Run) bila pemeriksaan harga harian terlewat.

### B. Deploy baru merusak situs
1. Dashboard Vercel > Deployments > deploy produksi sebelumnya yang sehat > **Instant Rollback**. Tanpa build ulang, hitungan detik. Paket Hobby hanya bisa rollback ke SATU deploy sebelumnya; untuk deploy yang lebih lama pakai **Promote** (CLI: `npx vercel promote <url-deploy> --scope ardinendradewa21s-projects`), seperti 5 Des 2026. Selama rollback/promote manual aktif, merge baru ke `main` tidak otomatis tayang sampai deploy barunya dipromosikan.
2. Buat branch perbaikan dari `main`, perbaiki, uji, merge seperti biasa. Rollback dilepas otomatis saat deploy baru dipromosikan.
3. Bila deploy membawa migrasi DB, cek apakah kode lama masih cocok dengan skema baru sebelum rollback. Migrasi CekHarga selalu menambah (kolom/fungsi baru), jadi kode lama umumnya tetap jalan.

### C. Data terhapus atau rusak
1. Jangan menulis apa pun lagi ke tabel yang terdampak.
2. Soft delete: produk, penawaran, toko, kampanye bisa dipulihkan dengan mengosongkan `deleted_at` (admin punya tombol pulihkan untuk penawaran). `price_observations` tidak pernah dihapus.
3. Bila perlu backup: `npx -y @insforge/cli backups list`, lalu **uji dulu** di backend branch terpisah. `backups restore` di cloud MENIMPA seluruh database dan storage produksi, semua data sesudah titik backup hilang. Hanya atas persetujuan PO.

### D. Kunci bocor
1. Putar kunci: `npx -y @insforge/cli secrets rotate api-key --grace-hours 2` (kunci baru tampil sekali).
2. Perbarui env Vercel (`INSFORGE_API_KEY`, dll.) lalu redeploy, sebelum masa tenggang habis.
3. Kunci OpenRouter: ganti di dashboard OpenRouter dan env Vercel.

### E. Kredit OpenRouter habis
Tanya AI menampilkan galat dan formulir tanpa AI tetap jalan. Cek `npx -y @insforge/cli ai overview`, isi ulang kredit, tidak perlu redeploy.

## 3. Setelah gangguan
- Tutup issue `insiden` dengan catatan: mulai, pulih, penyebab, dampak, tindakan.
- Bila penyebabnya di kode, tambahkan tes yang menangkapnya.
- Perbarui runbook ini bila ada langkah yang kurang.

## 4. Belum tersedia (lihat `AUDIT-FULLSTACK-2026-12.md`)
- Error tracking dengan alert (Sentry): menunggu akun dan DSN dari PO.
- Jadwal backup InsForge dan uji restore: menunggu login platform InsForge.
