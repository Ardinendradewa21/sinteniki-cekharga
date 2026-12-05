-- Kompatibilitas Supabase: tambalan hasil get_advisors (5 Desember 2026).
--
-- 1. search_path dikunci pada dua fungsi yang belum menyetelnya (lint 0011).
--    Isi keduanya sudah memakai nama tabel lengkap (public.*).
-- 2. forbid_hard_delete() adalah fungsi trigger SECURITY DEFINER. Supabase
--    memberi EXECUTE ke anon/authenticated secara bawaan, jadi dicabut
--    (lint 0028/0029). Trigger tetap berjalan karena hak EXECUTE hanya
--    diperiksa saat CREATE TRIGGER.
-- 3. Sequence di public tidak perlu bisa dipakai klien publik; semua tulis
--    lewat kunci server.
-- 4. Objek baru di public tidak lagi otomatis terbuka untuk anon/authenticated
--    (arah bawaan Supabase ke depan). service_role tetap mendapat hak bawaan.
--    Akibatnya: tabel atau RPC publik baru WAJIB diberi GRANT eksplisit di
--    migrasinya sendiri, seperti yang sudah dilakukan migrasi lama.
--
-- Yang sengaja TIDAK diubah: ad_live_creatives(), ad_active_slots(),
-- ad_ads_txt() memang RPC publik (ADS-CONTEXT §14.1), dan 31 tabel "RLS tanpa
-- policy" memang tertutup total untuk anon (hanya kunci server).

ALTER FUNCTION public.ad_rollup_and_purge(INTEGER) SET search_path = public, pg_temp;
ALTER FUNCTION public.import_batches_stamp_applied_at() SET search_path = public, pg_temp;

REVOKE EXECUTE ON FUNCTION public.forbid_hard_delete() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE USAGE, SELECT, UPDATE ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
