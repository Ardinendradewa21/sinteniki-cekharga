-- Kompatibilitas Supabase (ditambahkan 5 Desember 2026, migrasi dari InsForge).
--
-- InsForge menyediakan fungsi bawaan system.update_updated_at() yang dipakai
-- trigger updated_at di 24 tempat sejak migrasi pertama. Supabase tidak punya
-- fungsi itu, jadi dibuat di sini dengan perilaku yang sama. Nama berkas sengaja
-- bertanggal sebelum migrasi pertama supaya skema bisa dipasang dari nol secara
-- berurutan; migrasi lama tidak diedit.
--
-- Skema `system` tidak diekspos Data API (hanya `public`), dan fungsinya tidak
-- bisa dipanggil lewat RPC.

CREATE SCHEMA IF NOT EXISTS system;

CREATE OR REPLACE FUNCTION system.update_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON SCHEMA system FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION system.update_updated_at() FROM PUBLIC, anon, authenticated;
