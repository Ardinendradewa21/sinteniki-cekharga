# Konteks Migrasi Backend: InsForge ke Supabase

Dokumen konteks untuk Claude Code. Simpan di `docs/ops/MIGRASI-SUPABASE.md` lalu rujuk dari `CLAUDE.md`.
Dibuat 5 Desember 2026 dari pembacaan kode `main` (commit terbaru saat itu).

Dokumen ini melengkapi `CLAUDE.md`, tidak menggantikannya. Alur kerja dengan PO, checklist full stack
13 area, dan Aturan System Design tetap berlaku penuh selama migrasi.

---

## 0. Status pelaksanaan (diperbarui 7 Desember 2026)

Produksi `cekharga-id.vercel.app` memakai Supabase sejak 7 Desember 2026 (merge `844e5b4` dari branch
`migrasi/supabase`). Bagian 1 dan seterusnya adalah rencana awal dan disimpan sebagai riwayat. Proyek Supabase `cekharga` (ref `cmnrlcylzomortkbnrhb`, ap-southeast-1).

Keputusan PO (5 Des 2026): data dari snapshot cache plus InsForge bila pulih; Claude membuat dan
mengisi proyek lewat MCP/psql; lupa sandi lewat email dimatikan (skrip); kunci OpenRouter milik
sendiri; worker per menit lewat pg_cron; foto yang tidak punya URL gambar asli menyusul.

| Tiket | Status | Catatan |
|---|---|---|
| SB-02 skema | Selesai | 43 migrasi via psql (MCP `apply_migration` dengan DROP otomatis ditolak di VS Code). Riwayat di `supabase_migrations.schema_migrations`. RLS 40/40 tabel; anon tanpa hak tulis, hanya 3 RPC iklan publik. |
| SB-03 klien | Selesai | `src/lib/backend/supabase.ts`; `@insforge/sdk` dihapus. Tulis dibatasi 30 detik di `resilient-fetch.ts` (supabase-js tanpa timeout). |
| SB-04 pemanggil | Selesai | 45 file. |
| SB-05 auth | Selesai | `@supabase/ssr`, cookie httpOnly, `getUser()` di DAL, `getClaims()` di proxy. Satu akun admin sudah dibuat PO (5 Des 2026); akun staf lain dibuat dengan `scripts/create-admin.mjs`. |
| SB-06 storage | Selesai | 3 bucket (`20261205090100`). |
| SB-07 worker | Selesai | `20261205100000`: job `cekharga-import-worker` tiap menit. 7 Des 2026: `IMPORT_WORKER_SECRET` di Vercel disamakan dengan `.env.local`, Vault `cekharga_worker_url` dan `cekharga_worker_secret` diisi, dan `net._http_response` mencatat 200. Mengganti nilainya: SOP-DEPLOY-VERCEL §5. |
| SB-08 data | Selesai | Server InsForge ditutup; data diselamatkan dari cache, CSV impor, dan sumber asli (22 Des 2026). Yang tidak bisa kembali dicatat di bawah. |
| SB-09 dokumen | Selesai | `AGENTS.md`, `CLAUDE.md`, README, runbook, SOP, audit, dan komentar kode. Laporan QA, backlog, dan catatan kejadian lama yang menyebut InsForge dibiarkan sebagai riwayat. |
| SB-10 produksi | Selesai | Preview lalu produksi 7 Des 2026: CI lulus, 9 alamat publik 200, smoke publik dan keamanan 17/17. Login admin, dasbor, dan Pusat Impor lulus smoke GitHub di produksi setelah akun QA dibuat (19 lulus, 2 dilewati). |

**SB-08, isi data dari snapshot** (`scripts/ops/seed-dari-snapshot.ts`, idempoten). Sumber: cache data
Next 4 Des 2026 22.32 WIB, disimpan di `C:\laragon\www\cekharga-penyelamatan-data-2026-12-05\`
(di luar Git).

- Masuk: 81 produk (`source_key` diturunkan dari URL GSMArena), 282 varian, 277 penawaran
  (`store_id` dipetakan lewat slug), 242 harga terakhir, 242 pemeriksaan berhasil terakhir,
  3 ringkasan ulasan, 6 redirect slug, 5 ilustrasi generik, 144 foto (diunduh ulang dari URL gambar
  asli lewat `reprocessAssetPhoto`, 0 gagal).
- 585 foto hanya menyimpan URL halaman. Barisnya beserta kunci storage InsForge tercatat di
  `foto-menunggu-insforge.json` (folder penyelamatan). 14 Des 2026 (persetujuan PO): 61 di antaranya
  dipulihkan dari cache optimasi gambar Next yang ikut diselamatkan (`images-main`, `images-rv03`)
  lewat `scripts/ops/pulihkan-foto-dari-cache.ts`. Akibatnya 56 produk yang sebelumnya tanpa foto
  kini punya minimal satu foto, dan sampul Opal White Xiaomi 17T kembali. Foto itu berukuran asli
  (kebanyakan 160x212 dari GSMArena), hanya dikodekan ulang, dan id barisnya sama dengan data lama.
  Daftarnya ada di `foto-dipulihkan-dari-cache.json`. Foto ini kemudian
  diganti berkas aslinya pada 22 Des 2026 (lihat di bawah).
- Tidak ada di snapshot: riwayat harga sebelum harga terakhir, data iklan (advertiser, PKS, IO,
  materi, event), `admin_users`, riwayat impor/job, dan produk draft. Cache data
  4 Des 2026 menunjukkan `compare_pairs` kosong, tidak ada materi iklan yang tayang, dan pengaturan
  iklan (ID AdSense, kontak sales, PPN, ads.txt) masih kosong. Slot iklan di Supabase sama dengan
  cache itu. Jadi data iklan yang hilang hanya kampanye uji internal (house ad Rp0). Ulasan YouTube juga tidak ada di snapshot, tetapi sudah terisi ulang dari sinkronisasi
  harian (11 Des 2026: 336 video, 364 kandidat).
- Temuan data lama yang ikut terbawa (bukan akibat migrasi): `qa:sql` SQL-04 (2 penawaran Shopee
  ber-`http://`; diperbaiki 7 Des 2026, formulir admin dan impor kini menyimpan https) dan SQL-12
  (115 penawaran belum diperiksa ulang > 7 hari per 7 Des 2026).

**Penyelamatan akhir (22 Des 2026).** PO memutuskan tidak menunggu InsForge karena servernya ditutup.
Semua skrip di bawah idempoten, bawaannya dry-run, dan membaca folder penyelamatan.

| Data | Hasil | Cara |
|---|---|---|
| Riwayat harga | 1.864 titik harga dan 1.864 pemeriksaan (11 Sep sampai 3 Des 2026) | `scripts/ops/pulihkan-riwayat-harga-dari-cache.ts`; harga terkini tidak berubah |
| Foto produk | 585 foto: 518 ditambahkan, 57 foto hasil cache diganti berkas asli, 10 tanpa URL asli | `scripts/ops/pulihkan-foto-dari-url-asli.ts`; URL asli dibuktikan lewat hash kunci storage lama, jadi produk dan warna tidak bisa tertukar |
| Produk draft | 35 produk, 109 varian, 20 penawaran, 21 titik harga, dan 10 foto | `scripts/ops/pulihkan-draf-dari-snapshot.ts` dari snapshot September sampai November; semuanya draft, tidak tampil di situs |
| Pengecualian model | 13 dari 19 kunci | skrip yang sama; bersumber dari `data/backups/2026-10-08-kurasi-katalog.json` dan migrasi `20261008120000` |
| Harga di CSV impor | Tidak ditambah | dibandingkan dengan riwayat; hampir semuanya sudah tercatat, sisanya baris tanpa penawaran di katalog atau harga yang berbeda dari riwayat |

Setelah pemulihan: semua berkas foto di storage menjawab 200, tidak ada berkas yatim, dan tidak ada `src`
yang menunjuk InsForge. Salinan CSV impor ada di `csv-impor/` pada folder penyelamatan.

**Tidak bisa dipulihkan:**

- 10 foto lama yang URL aslinya tidak ditemukan. 4 di antaranya tetap tampil dari versi cache (Reno15
  Pro Max, Galaxy S26 FE, Galaxy S25 Ultra, Redmi 17), dan 6 foto tambahan hilang (vivo X300 Ultra 2,
  vivo Y21d, vivo Y05, Moto G67 Power, Galaxy A17 Light Blue). Semua produk terbit tetap berfoto.
- 3 foto draft (vivo Y19s Pro, vivo Y29, vivo Y03t).
- 6 kunci pengecualian model yang tidak tertulis di repo. Bila model yang tidak dijual di Indonesia
  muncul lagi dari Tarik otomatis, catat ulang sesuai SOP-IMPOR-DATA §7.1.
- Kampanye iklan uji internal, akun staf lama, dan riwayat impor/job.

---

## 1. Tujuan dan batasan

1. Mengganti seluruh pemakaian InsForge (database, auth, storage, schedules) dengan Supabase paket gratis,
   karena backend InsForge tidak lagi bisa diandalkan (gateway 502/504 dan baca macet sejak 4 Desember 2026).
2. Perilaku aplikasi untuk pengunjung dan admin tidak berubah. Ini migrasi infrastruktur, bukan fitur baru:
   tidak ada perubahan UI, copy, aturan PRD, atau DESIGN.md.
3. Prinsip keamanan yang sudah ada dipertahankan:
   1. Tidak ada kunci berprefiks `NEXT_PUBLIC`. Semua akses backend tetap di server (`import "server-only"`).
   2. Jalur katalog publik tetap memakai kunci publik supaya RLS di database ikut menyaring data draft.
   3. Jalur admin tetap memakai kunci rahasia (setara service role) dan gerbang `requireAdmin`/`requireStaff`.
4. Paket gratis Supabase: database 500 MB per proyek, storage 1 GB, egress 5 GB, dan proyek dijeda bila
   aktivitas database terlalu sedikit selama seminggu. Semua keputusan desain harus muat di batas ini.
5. Region proyek: Southeast Asia (Singapore), paling dekat dengan pengguna Indonesia.

## 2. Keputusan yang sudah dikunci

1. Backend baru: Supabase (Postgres + PostgREST + Auth + Storage + pg_cron/pg_net).
2. Klien: `@supabase/supabase-js` untuk server (admin dan publik) dan `@supabase/ssr` untuk sesi admin.
3. API key memakai model kunci baru Supabase: publishable key (`sb_publishable_...`) dan secret key
   (`sb_secret_...`). Keduanya tetap hanya dibaca di server.
4. Penamaan env baru (menggantikan `INSFORGE_*`):

   | Lama | Baru | Catatan |
   | - | - | - |
   | `INSFORGE_URL` | `SUPABASE_URL` | `https://<ref>.supabase.co` |
   | `INSFORGE_API_KEY` | `SUPABASE_SECRET_KEY` | setara service role, server-only |
   | `INSFORGE_ANON_KEY` | `SUPABASE_PUBLISHABLE_KEY` | tetap tanpa `NEXT_PUBLIC` |

5. Nama bucket tidak berubah: `product-images` (publik), `ad-creatives` (publik), `ad-contracts` (privat).
6. Nama tabel, kolom, dan RPC tidak berubah. File migrasi lama di `migrations/` dipakai ulang apa adanya,
   kecuali bagian yang khusus InsForge (lihat bagian 5).
7. Mode demo (`CEKHARGA_DATA_SOURCE=demo`) tetap harus jalan tanpa kredensial apa pun.

## 3. Peta ketergantungan InsForge di kode saat ini

Hasil pemindaian: 56 file menyentuh InsForge. Pemakaian SDK: `database.from` 41 kali, `database.rpc` 10 kali
(23 nama RPC berbeda di seluruh repo), `storage.from` 9 kali, `auth.getCurrentUser` 1 kali.

### 3.1 Titik inti (diganti total)

| File | Peran sekarang | Pengganti |
| - | - | - |
| `src/lib/backend/insforge.ts` | `getInsforgeAdminClient()` dan `getInsforgePublicClient()` | `src/lib/backend/supabase.ts` dengan `getAdminClient()` dan `getPublicClient()` |
| `src/lib/auth/insforge-ssr.ts` | `createServerClient`/`createAuthActions` dari `@insforge/sdk/ssr` | `src/lib/auth/supabase-ssr.ts` dengan `createServerClient` dari `@supabase/ssr` |
| `proxy.ts` | `updateSession` InsForge | pola Proxy resmi `@supabase/ssr` (lihat 4.3) |
| `src/app/api/auth/refresh/route.ts` | endpoint refresh token InsForge | DIHAPUS, refresh ditangani Proxy |
| `src/lib/backend/resilient-fetch.ts` | retry baca + circuit breaker | dipertahankan, dioper lewat `global.fetch`; pesan log diganti `[backend]` |
| `src/lib/backend/health.ts` | probe `/api/health` dan `/api/database/tables` | probe baru (lihat 4.6) |
| `scripts/require-backend.mjs` | cek InsForge saat build produksi | cek Supabase (lihat 4.6) |
| `scripts/create-admin.mjs`, `scripts/ganti-sandi-admin.mjs` | REST admin InsForge + `.insforge/project.json` | `supabase.auth.admin.*` + env |
| `next.config.ts` | `remotePatterns` dan CSP untuk host InsForge | host dan path Supabase Storage |

### 3.2 Pemanggil (cukup ganti import dan nama fungsi)

Semua file berikut memakai `getInsforgeAdminClient()`/`getInsforgePublicClient()` dengan pola
`.database.from(...)`/`.database.rpc(...)`. Di Supabase tidak ada namespace `.database`:
`client.database.from(x)` menjadi `client.from(x)`, `client.database.rpc(x)` menjadi `client.rpc(x)`.

`src/lib/admin/{actions,audit,compare-pair-actions,photo-admin-actions,product-photos,queries}.ts`,
`src/lib/ads/{admin-actions,admin-queries,admin-storage,decision,events,lead-actions,maintenance,media-kit,settings}.ts`,
`src/lib/assistant/ai/{client,quota}.ts`, `src/lib/auth/{actions,dal}.ts`,
`src/lib/backend/{catalog-repository,paged-read}.ts`, `src/lib/catalog/{compare-pairs,price-history}.ts`,
`src/lib/import/{batches,jobs,offer-runner,photo-actions,photo-gallery,photo-jobs,price-refresh,product-images,raw-rows,spec-runner,stores,undo}.ts`,
`src/lib/reviews/{actions,digest,queries,sync}.ts`, `src/lib/scrape/{cooldown,jobs,resolve,sessions}.ts`,
`src/app/ads.txt/route.ts`, `src/app/admin/(workspace)/ulasan/[id]/page.tsx`,
`src/app/admin/(workspace)/iklan/pks/[id]/berkas/route.ts`.

Juga: `scripts/qa/sql-checks.mjs`, `scripts/tests/integration/import-flow.test.ts`,
`e2e/admin/admin.spec.ts`, `e2e/security/access.spec.ts`.

### 3.3 Dokumen dan konfigurasi yang menyebut InsForge

`AGENTS.md` (blok `INSFORGE:START ... END`), `CLAUDE.md` (daftar Context7, catatan `resilientFetch`),
`.env.example`, `docs/ops/RUNBOOK-PEMULIHAN.md`, `docs/ops/AUDIT-FULLSTACK-2026-12.md`, komentar di
`src/app/api/admin/import/worker/route.ts` dan `src/app/api/cron/daily/route.ts`, direktori `.insforge/`.

## 4. Peta API: InsForge ke Supabase

Selalu cek Context7 (`/supabase/supabase`, `/supabase/supabase-js`, `/supabase/ssr`) sebelum menulis kode,
sesuai aturan `CLAUDE.md` poin 4. Skill yang relevan: `supabase:supabase` dan
`supabase:supabase-postgres-best-practices`.

### 4.1 Klien

1. Admin: `createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: resilientFetch() } })`.
2. Publik: sama, dengan `SUPABASE_PUBLISHABLE_KEY`. Klien ini harus tunduk RLS (peran `anon`).
3. Validasi env tetap malas dengan zod, pesan galat menyebut nama variabel baru dan menyarankan
   `CEKHARGA_DATA_SOURCE=demo`.
4. `hasInsforgeCredentials()` menjadi `hasBackendCredentials()`.

### 4.2 Database

1. Query builder Supabase juga PostgREST, jadi `.select/.eq/.in/.is/.gte/.lte/.order/.range/.limit/.single/.maybeSingle/.upsert(onConflict)` tetap.
2. Insert: InsForge mewajibkan array. Supabase menerima array maupun objek; biarkan array.
3. Bentuk galat berbeda: Supabase mengembalikan `PostgrestError` (`message`, `code`, `details`, `hint`).
   `describeError` di `paged-read.ts` sudah membaca `message` dan `code`; pastikan tetap terbaca.
4. Pemecahan `.in()` per panjang URL (`MAX_IN_URL_CHARS = 1800`) dipertahankan. Batas URL Supabase berbeda,
   tetapi nilai konservatif ini aman. Paginasi `PAGE_SIZE = 1000` cocok dengan `max-rows` bawaan Supabase.
5. Setelah semua pemanggil diganti, jalankan `pnpm typecheck`. Galat tipe adalah daftar kerja yang paling bisa
   dipercaya. Pertimbangkan `generate_typescript_types` dari MCP Supabase hanya bila PO setuju; itu perubahan
   di luar lingkup migrasi.

### 4.3 Auth admin

| InsForge | Supabase |
| - | - |
| `createServerClient({ baseUrl, anonKey, cookies })` | `createServerClient(url, publishableKey, { cookies: { getAll, setAll } })` |
| `client.auth.getCurrentUser()` | `client.auth.getUser()` (diverifikasi ke server Auth) |
| `createAuthActions().signInWithPassword` | `client.auth.signInWithPassword` |
| `createAuthActions().signOut` | `client.auth.signOut` |
| `updateSession` di `proxy.ts` | buat `createServerClient` di Proxy lalu panggil `auth.getClaims()` |
| `createRefreshAuthRouter` | tidak perlu, hapus route-nya |

Catatan pelaksanaan:

1. Di `getSessionClient` (Server Component), `setAll` dibungkus try/catch karena Server Component tidak boleh
   menulis cookie. Penulisan cookie dan header cache terjadi di Proxy.
2. Di Proxy, salin juga header `cache-control`, `expires`, dan `pragma` yang diterima `setAll` ke response,
   supaya respons bersesi tidak di-cache CDN.
3. `matcher` Proxy tetap `["/admin/:path*"]`; `/api/auth/:path*` dihapus bersama route refresh.
4. `getSession` di `dal.ts` memakai `getUser()`, bukan membaca sesi dari cookie saja. Gerbang keamanan tetap di
   `requireAdmin`; Proxy hanya menyegarkan sesi.
5. Rate limit login di `auth/actions.ts` dan pesan galat seragam tidak berubah.
6. Nama cookie berubah menjadi `sb-<ref>-auth-token`; semua sesi lama otomatis tidak berlaku. Ini wajar.

### 4.4 Storage

| InsForge | Supabase | Dampak di kode |
| - | - | - |
| `upload(key, blob)` mengembalikan `{ key, url }`, kunci bisa diganti | `upload(path, body, { contentType, upsert: false, cacheControl })` mengembalikan `{ path, fullPath }` | `product-images.ts` dan `admin-storage.ts`: kunci tersimpan = `data.path`, URL dari `getPublicUrl(path).data.publicUrl` |
| `remove(key)` satu kunci | `remove([path, ...])` selalu array | `photo-admin-actions.ts`, `product-images.ts`, `admin-storage.ts` |
| `remove(group)` mengembalikan `data.results` | `remove([...])` mengembalikan `data: FileObject[]` | `undo.ts` fungsi `removeObjects`: hitung dari panjang `data` |
| `createSignedUrl(key, 300)` | `createSignedUrl(path, 300)`, hasil `data.signedUrl` | route `iklan/pks/[id]/berkas` hampir tidak berubah |
| URL publik `https://<host>/api/storage/buckets/<bucket>/objects/<key>` | `https://<ref>.supabase.co/storage/v1/object/public/<bucket>/<key>` | `next.config.ts`, `safeAdminImageSrc` di `admin/queries.ts`, data lama di DB |

Pastikan `contentType` selalu dikirim (`image/webp`/`image/avif`/`application/pdf`), karena tanpa itu
Supabase menyimpan sebagai `application/octet-stream` atau `text/plain`.

Image Transformation Supabase tidak tersedia di paket gratis. Tidak masalah: optimasi sudah dilakukan `sharp`
sebelum unggah dan `next/image` di Vercel.

Bucket dibuat lewat migrasi baru (lihat 5.2), bukan lewat dashboard, supaya bisa diulang.

### 4.5 Tugas terjadwal

Sekarang ada dua sumber jadwal:

1. `vercel.json`: `/api/cron/daily` (23.00 UTC) dan `/api/cron/worker` (01.00 UTC). Tidak berubah.
2. InsForge Schedules memanggil `POST /api/admin/import/worker` tiap menit dengan Bearer `IMPORT_WORKER_SECRET`.
   Ini yang hilang dan harus diganti.

Pengganti: `pg_cron` + `pg_net` di Supabase.

1. Aktifkan ekstensi `pg_cron` dan `pg_net` lewat migrasi.
2. Simpan URL produksi dan `IMPORT_WORKER_SECRET` di Supabase Vault, bukan ditulis langsung di SQL migrasi.
3. Jadwal `* * * * *` memanggil `net.http_post` ke `/api/admin/import/worker` dengan header
   `Authorization: Bearer <secret dari vault>`.
4. Migrasi pembuatan jadwal TIDAK berisi rahasia. Nilai Vault diisi PO lewat dashboard atau SQL terpisah
   yang tidak di-commit.
5. Endpoint worker tetap idempoten dan memakai klaim `scrape_claim_job`/`import_claim_batch`, jadi pemanggilan
   ganda tetap aman.

### 4.6 Health check dan penjaga build

1. `health.ts`: ganti dua probe InsForge dengan satu pembacaan `select("id", { head: true, count: "exact" })`
   pada setiap tabel di `REQUIRED_CATALOG_TABLES` memakai klien admin. Tabel yang galat dengan kode
   `42P01` (relation does not exist) atau `PGRST205` masuk `missingTables`. Galat 401/403 tetap berarti
   kredensial ditolak. Pesan publik tetap tanpa URL, kunci, atau nama tabel.
2. `require-backend.mjs`: probe `GET ${SUPABASE_URL}/auth/v1/health` dengan header `apikey: SUPABASE_PUBLISHABLE_KEY`.
   Perilaku tiga percobaan, timeout, dan bypass `CEKHARGA_SKIP_BACKEND_CHECK=1` tidak berubah.
   Cek Context7 dulu untuk memastikan endpoint health yang benar.

### 4.7 Hal lain yang ikut terdampak

1. `AI_QUOTA_SECRET` dan `ADS_EVENT_SECRET` sekarang punya cadangan `INSFORGE_API_KEY`. Ganti cadangannya ke
   `SUPABASE_SECRET_KEY`, dan isi keduanya secara eksplisit di Vercel. Karena databasenya baru, perubahan nilai
   HMAC tidak merusak data lama.
2. `OPENROUTER_API_KEY` sebelumnya ditarik lewat `npx @insforge/cli ai setup`. Kunci ini kemungkinan terikat ke
   InsForge. PO perlu kunci OpenRouter sendiri dari openrouter.ai. Kode di `assistant/ai/client.ts` sudah
   memanggil `https://openrouter.ai/api/v1` langsung, jadi cukup ganti nilai env dan teks petunjuk di
   `client.ts` baris sekitar 122.
3. CSP di `next.config.ts`: `img-src` diganti ke origin Supabase.

## 5. Database: skema, keamanan, dan data

### 5.1 Skema

1. Jalankan 38 file `migrations/*.sql` berurutan di proyek Supabase baru, lewat MCP Supabase
   (`apply_migration`) atau Supabase CLI. Jangan menyalin semua ke satu file.
2. Hal yang sudah kompatibel dan tidak perlu diubah: `auth.users(id)` (9 foreign key), peran `anon` dan
   `authenticated` (14 policy dan GRANT), RLS aktif di 43 dari 43 tabel, 27 fungsi `SECURITY DEFINER` yang
   sudah di-REVOKE dari `PUBLIC, anon, authenticated`, dan 3 RPC iklan publik yang sengaja di-GRANT ke `anon`.
3. Bila ada migrasi yang gagal karena sintaks atau fungsi khusus InsForge, buat perbaikan di migrasi baru
   bernama `2026120500xxxx_supabase-compat-*.sql`. Jangan mengedit migrasi lama, supaya riwayat tetap jujur.
4. Dua fungsi tanpa REVOKE (`forbid_hard_delete`, `import_batches_stamp_applied_at`) adalah fungsi trigger dan
   tidak bisa dipanggil lewat RPC. Aman, tidak perlu diubah.

### 5.2 Migrasi baru khusus Supabase

1. `..._storage-buckets.sql`: buat tiga bucket di `storage.buckets` (publik/privat, `file_size_limit`,
   `allowed_mime_types`). Tidak perlu policy `storage.objects` untuk `anon`/`authenticated`, karena semua
   unggah dan hapus lewat secret key di server. Bucket publik tetap bisa dibaca lewat URL publik.
2. `..._schedules.sql`: ekstensi `pg_cron` dan `pg_net`, serta jadwal worker impor (lihat 4.5).

### 5.3 Pemeriksaan keamanan wajib setelah skema terpasang

Supabase memberi hak bawaan ke `anon` dan `authenticated` untuk objek baru di skema `public`. RLS yang aktif
menutup tabel, tetapi fungsi dan view perlu dicek.

1. Jalankan `get_advisors` (security dan performance) dari MCP Supabase. Semua temuan level ERROR wajib nol.
2. Pastikan view `public.ad_daily_report` dan view harga (`offer_latest_price`, `offer_last_success_check`)
   tidak membuka data yang seharusnya tertutup. View di Postgres berjalan dengan hak pembuatnya kecuali diberi
   `security_invoker = true`. Laporkan temuan ke PO sebelum mengubah.
3. Uji dengan klien publik: baca produk draft harus kosong, panggil RPC admin (mis. `admin_set_photo_order`)
   harus ditolak.

### 5.4 Data

InsForge sedang tidak bisa diandalkan, jadi ada dua jalur. PO memilih salah satunya.

1. Jalur A, salin data (bila InsForge sempat menjawab):
   1. Ekspor data saja (tanpa skema) dari InsForge: `pg_dump --data-only` lewat connection string InsForge,
      atau fitur export/backup CLI InsForge.
   2. Impor ke Supabase setelah skema terpasang, dengan trigger dimatikan sementara
      (`session_replication_role = replica`) supaya trigger soft delete dan stempel waktu tidak mengubah data.
   3. Kolom yang merujuk `auth.users` (`actor_id`, `created_by`, `reviewed_by`, `decided_by`) diisi ulang ke
      id admin baru, atau NULL bila tidak bisa dipetakan. Id pengguna di Supabase Auth berbeda dari InsForge.
   4. Tabel `admin_users` dibuat ulang lewat `scripts/create-admin.mjs` versi baru, bukan disalin.
   5. Salin objek storage per bucket, lalu ganti URL lama di kolom `url`/`image_url` dengan UPDATE
      `replace(url, '<prefix InsForge>', '<prefix Supabase>')`. Hitung jumlah baris sebelum dan sesudah.
2. Jalur B, bangun ulang (bila InsForge tetap mati):
   1. Pasang skema kosong.
   2. Isi ulang lewat fitur aplikasi sendiri: Tarik otomatis untuk spesifikasi, impor CSV gabungan untuk harga
      dan foto dari spreadsheet data CekHarga, dan tambah ulang toko serta pengaturan iklan dari admin.
   3. Riwayat harga lama (`price_observations`, `price_checks`) hilang. Ini harus disetujui PO.
3. Apa pun jalurnya, ukuran database harus dicek setelah impor
   (`select pg_size_pretty(pg_database_size(current_database()))`). Bila mendekati 500 MB, laporkan ke PO.

## 6. Urutan kerja (tiket)

Satu branch: `migrasi/supabase`. Commit per tiket. Jangan merge ke `main` sebelum PO setuju.

1. **SB-01 Persiapan.** Ringkas pemahaman, ajukan pertanyaan di bagian 9 ke PO lewat AskUserQuestion. Tidak ada
   kode.
2. **SB-02 Proyek dan skema.** Buat proyek Supabase (region Singapore) atas persetujuan PO, jalankan 38 migrasi,
   tambah migrasi bucket, jalankan `get_advisors`. Laporkan hasilnya.
3. **SB-03 Lapisan klien.** `pnpm add @supabase/supabase-js @supabase/ssr`, buat `src/lib/backend/supabase.ts`,
   sesuaikan `resilient-fetch.ts`, perbarui `.env.example`.
4. **SB-04 Pemanggil database.** Ganti semua import dan `.database.` di daftar 3.2. Jalankan `pnpm typecheck`
   sampai bersih.
5. **SB-05 Auth admin.** `supabase-ssr.ts`, `proxy.ts`, `dal.ts`, `auth/actions.ts`, hapus route refresh,
   tulis ulang `create-admin.mjs` dan `ganti-sandi-admin.mjs`.
6. **SB-06 Storage.** `product-images.ts`, `admin-storage.ts`, `photo-admin-actions.ts`, `undo.ts`, route
   berkas kontrak, `safeAdminImageSrc`, `next.config.ts` (remotePatterns + CSP).
7. **SB-07 Jadwal, health, build.** Migrasi pg_cron/pg_net, `health.ts`, `require-backend.mjs`, cadangan HMAC.
8. **SB-08 Data.** Jalur A atau B sesuai keputusan PO.
9. **SB-09 Bersih-bersih.** `pnpm remove @insforge/sdk`, hapus `.insforge/`, `src/lib/auth/insforge-ssr.ts`,
   `src/lib/backend/insforge.ts`; perbarui `AGENTS.md`, `CLAUDE.md`, `RUNBOOK-PEMULIHAN.md`,
   `AUDIT-FULLSTACK-2026-12.md`; jalankan `pnpm lint:unused` (knip).
10. **SB-10 Verifikasi dan deploy.** Bagian 7, lalu deploy preview, lalu minta persetujuan PO untuk merge.

## 7. Definisi selesai

1. `grep -ri "insforge" src scripts e2e proxy.ts next.config.ts package.json` tidak mengembalikan apa pun.
2. `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm lint:unused` lulus.
3. `pnpm test:e2e:smoke` lulus di server lokal port 3100 dengan `CEKHARGA_DATA_SOURCE=live`.
4. Mode demo tetap jalan tanpa env Supabase.
5. Uji manual admin: masuk, keluar, sesi tetap hidup setelah access token kedaluwarsa, pengguna bukan admin
   ditolak, aksi admin tanpa sesi ditolak di server.
6. Uji manual storage: unggah foto produk, foto tampil di halaman publik lewat `next/image`, hapus foto,
   undo impor menghapus objeknya, materi iklan tampil, berkas kontrak terbuka lewat URL bertanda tangan.
7. Uji RLS: klien publik tidak bisa membaca produk draft dan tidak bisa memanggil RPC admin.
8. `get_advisors` tanpa temuan ERROR.
9. Jadwal worker tercatat berjalan di `cron.job_run_details` dan endpoint worker membalas 200.
10. Deploy preview Vercel berstatus READY dengan env baru, dan halaman detail produk tidak 500.
11. Laporan akhir mengikuti format `CLAUDE.md` poin 8 dan menyebut area checklist yang tersentuh
    (3 Database & storage, 4 Auth, 5 Hosting, 6 Compute, 8 Keamanan & RLS, 12 Log, 13 Pemulihan).

## 8. Risiko dan cara mundur

1. Proyek dijeda karena sepi. Cron harian Vercel dan worker pg_cron menjaga ada aktivitas, tetapi tetap cek
   dashboard. Bila dijeda, pulihkan dari dashboard Supabase.
2. Storage 1 GB penuh. Foto sudah dioptimasi `sharp`. Batas galeri di `photo-rules.ts` (60 per produk) tetap
   berlaku. Pantau ukuran bucket setelah impor foto.
3. Tidak ada backup otomatis di paket gratis. Folder `migrations/` adalah sumber skema. Untuk data, jadwalkan
   `pg_dump` manual mingguan oleh PO dan catat di `RUNBOOK-PEMULIHAN.md`.
4. Cara mundur: selama belum merge ke `main`, produksi tidak tersentuh. Setelah merge, mundur berarti
   mempromosikan ulang deploy lama di Vercel (yang masih memakai InsForge, bila InsForge pulih).

## 9. Pertanyaan untuk PO sebelum mulai (SB-01)

1. Data: coba salin dari InsForge dulu (Jalur A), atau langsung bangun ulang (Jalur B)?
2. Apakah PO sudah punya akun Supabase dan organisasi paket gratis, atau proyek dibuat lewat MCP Supabase?
3. Apakah PO sudah punya kunci OpenRouter sendiri?
4. Siapa saja admin yang harus dibuat ulang (email) setelah Auth pindah?

---

## Prompt pembuka untuk Claude Code

Tempel ini di sesi Claude Code setelah file ini disimpan di `docs/ops/MIGRASI-SUPABASE.md`:

```
Baca CLAUDE.md, AGENTS.md, dan docs/ops/MIGRASI-SUPABASE.md sampai habis.
Kita memigrasikan backend CekHarga dari InsForge ke Supabase paket gratis.
Ikuti alur kerja PO di CLAUDE.md dan urutan tiket di bagian 6 dokumen migrasi.
Mulai dari SB-01: ringkas pemahaman, sebutkan bagian yang ambigu, lalu ajukan
pertanyaan di bagian 9 lewat AskUserQuestion. Jangan menulis kode atau membuat
proyek Supabase sebelum saya konfirmasi. Pakai skill supabase dan
supabase-postgres-best-practices, dan cek Context7 sebelum memakai API Supabase.
```
