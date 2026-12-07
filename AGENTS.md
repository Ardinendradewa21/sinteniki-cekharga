<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Backend Supabase

Sejak 7 Desember 2026 produksi memakai [Supabase](https://supabase.com/docs) (Postgres, Auth, Storage, pg_cron). InsForge sudah tidak dipakai; jangan memakai skill `insforge*` atau `@insforge/*`. Riwayat dan status migrasi: `docs/ops/MIGRASI-SUPABASE.md`.

- **Proyek:** `cekharga`, ref `cmnrlcylzomortkbnrhb`, `ap-southeast-1`, paket gratis.
- **Skill:** muat `supabase` untuk kerja Supabase apa pun dan `supabase-postgres-best-practices` sebelum mengubah skema, RLS, indeks, atau fungsi.
- **Klien data:** hanya lewat `src/lib/backend/supabase.ts` (server-only). `getPublicClient()` memakai publishable key dan tunduk pada RLS; `getAdminClient()` memakai secret key, melewati RLS, jadi hanya dipanggil setelah `requireStaff`/`requireAdmin` atau dari job server.
- **Auth admin:** `@supabase/ssr` di `src/lib/auth/`. Hak akses dicek dengan `getUser()` di `dal.ts`; `proxy.ts` hanya menyegarkan sesi dan bukan gerbang akses.
- **Kredensial:** dari `.env.local` atau env Vercel, tanpa prefix `NEXT_PUBLIC`. Secret key `sb_secret_...` dikirim di header `apikey`, bukan `Authorization: Bearer`.

Pola penting:

- Perubahan skema selalu berkas baru di `migrations/`, dipasang dengan psql lewat `SUPABASE_DB_URL` dan dicatat di `supabase_migrations.schema_migrations`. Tabel baru wajib RLS, dan hak bawaan `anon`/`authenticated` yang tidak diperlukan dicabut.
- Satu baca Data API mengembalikan maksimal 1000 baris. Baca tabel penuh lewat helper berhalaman (`selectAll`, `selectWhereIn`).
- Storage: `remove()` menerima larik, dan `upload()` mengembalikan `data.path`. Simpan URL publik dan kuncinya.

## Skill desain & marketing pihak ketiga

Skill di `.claude/skills/` (`ui-ux-pro-max`, `design-taste-frontend`, `redesign-existing-projects`, `seo-audit`, `ai-seo`, `programmatic-seo`, `schema`, `site-architecture`, `copywriting`, `product-marketing`, `caveman`) bersifat saran umum. Kalau bertentangan dengan `docs/CekHarga_PRD_v2.md`, **PRD yang menang**:

- Tidak ada testimonial, popularitas, jumlah pengguna, urgensi/kelangkaan, atau badge "terverifikasi" tanpa bukti (PRD FR-01, FR-05).
- Tidak ada skor, peringkat, "terbaik", atau pemenang tunggal (PRD §3, FR-02, FR-04). Structured data `Product` tidak boleh memuat `aggregateRating`/`review` karangan.
- Harga kosong bukan nol; harga selalu menyebut varian acuan dan waktu pemeriksaan (PRD §7).
- Pertahankan token desain di `src/app/globals.css` dan font Urbanist (pilihan PO 18 November 2026; angka tabular tetap Plus Jakarta Sans) kecuali pemilik produk meminta perubahan; redesign bertahap, bukan tulis ulang.
- Aksesibilitas PRD §8 tetap wajib: target 44 px, kontras 4.5:1, focus terlihat.

Untuk UI publik, copy, dan animasi, muat `cekharga-antislop` bersama skill `antislop` (filter anti-slop v3.2.28, enam skill `antislop*`). `cekharga-antislop` berisi Design Read, dial, dan padanan aturan antislop dengan PRD; urutannya PRD > `cekharga-antislop` > `antislop*` > skill pihak ketiga lain.
