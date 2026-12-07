-- Kompatibilitas Supabase: rapikan hak bawaan (5 Desember 2026).
--
-- Supabase memberi anon/authenticated semua hak pada objek public yang dibuat
-- sebelum default privileges diubah (20261205090000). Migrasi lama hanya
-- mencabut dari PUBLIC, jadi sisa hak ini muncul di Supabase, tidak di InsForge.
--
-- 1. View harga terbaru hanya boleh dibaca. Kedua view sudah security_invoker
--    dan tidak bisa ditulis (DISTINCT ON), jadi ini perapian, bukan celah aktif.
-- 2. Fungsi trigger import_batches_stamp_applied_at() tidak perlu bisa dipanggil
--    lewat RPC. Trigger tetap berjalan.

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.offer_latest_price, public.offer_last_success_check
  FROM anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.import_batches_stamp_applied_at() FROM PUBLIC, anon, authenticated;
