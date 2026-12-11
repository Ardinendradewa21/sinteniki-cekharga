-- Riwayat pg_cron tidak dibersihkan otomatis oleh Supabase. Job worker per
-- menit (20261205100000) menambah 1.440 baris per hari; terukur 8.638 baris
-- pada 11 Desember 2026. Simpan 7 hari, sesuai panduan Supabase Cron.
--
-- cron.schedule dengan nama yang sama memperbarui job, jadi aman dijalankan ulang.
-- Mundur (rollback): select cron.unschedule('cekharga-cron-cleanup');

SELECT cron.schedule(
  'cekharga-cron-cleanup',
  '30 18 * * *', -- 01.30 WIB
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$
);
