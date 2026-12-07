-- Bucket storage Supabase (5 Desember 2026, pengganti bucket InsForge).
--
-- Nama bucket sama dengan di InsForge. Semua unggah/hapus berjalan di server
-- memakai secret key (service_role), jadi TIDAK ada policy storage.objects
-- untuk anon/authenticated. Bucket publik tetap bisa dibaca lewat URL publik
-- /storage/v1/object/public/<bucket>/<key>.
--
-- Batas mengikuti kode:
--   product-images : hasil sharp selalu WebP, maks 2 MB (product-images.ts).
--   ad-creatives   : PNG/JPEG/WebP/GIF, maks 500 KB (CREATIVE_IMAGE_MAX_BYTES).
--   ad-contracts   : PDF, maks 10 MB (CONTRACT_FILE_MAX_BYTES), PRIVAT; dibuka
--                    lewat signed URL 5 menit.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('product-images', 'product-images', true,  2097152,  ARRAY['image/webp']),
  ('ad-creatives',   'ad-creatives',   true,  512000,   ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  ('ad-contracts',   'ad-contracts',   false, 10485760, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE SET
  public             = EXCLUDED.public,
  file_size_limit    = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
