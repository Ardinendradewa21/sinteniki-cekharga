-- SB-07: worker impor/foto/job tiap menit lewat pg_cron + pg_net (5 Desember
-- 2026), pengganti InsForge Schedules. Keputusan PO: pg_cron Supabase.
--
-- Job memanggil POST <url> dengan `Authorization: Bearer <token>`, sama seperti
-- InsForge Schedules dulu (src/app/api/admin/import/worker/route.ts). URL dan
-- token TIDAK ditulis di migrasi; keduanya dibaca dari Supabase Vault saat job
-- berjalan. Selama salah satunya belum diisi, job tidak memanggil apa pun.
--
-- PO mengisi Vault SETELAH produksi memakai Supabase (bukan sebelumnya: deploy
-- lama masih membaca InsForge). Lewat SQL Editor:
--   select vault.create_secret('https://cekharga-id.vercel.app/api/admin/import/worker', 'cekharga_worker_url');
--   select vault.create_secret('<nilai IMPORT_WORKER_SECRET di Vercel>', 'cekharga_worker_secret');
--
-- Mundur (rollback): select cron.unschedule('cekharga-import-worker');

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- Skema `system` tidak diekspos Data API, jadi fungsi ini tidak bisa dipanggil
-- lewat /rest/v1/rpc. SECURITY DEFINER agar bisa membaca vault.decrypted_secrets.
CREATE OR REPLACE FUNCTION system.call_import_worker()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  worker_url text;
  worker_secret text;
BEGIN
  SELECT decrypted_secret INTO worker_url FROM vault.decrypted_secrets WHERE name = 'cekharga_worker_url';
  SELECT decrypted_secret INTO worker_secret FROM vault.decrypted_secrets WHERE name = 'cekharga_worker_secret';
  IF coalesce(worker_url, '') = '' OR coalesce(worker_secret, '') = '' THEN
    RETURN NULL;
  END IF;
  -- Timeout 60 s = maxDuration route worker (anggaran kerjanya 45 s).
  RETURN net.http_post(
    url := worker_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || worker_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
END;
$$;

REVOKE ALL ON FUNCTION system.call_import_worker() FROM PUBLIC, anon, authenticated;

-- cron.schedule dengan nama yang sama memperbarui job, jadi aman dijalankan ulang.
SELECT cron.schedule('cekharga-import-worker', '* * * * *', 'select system.call_import_worker()');
