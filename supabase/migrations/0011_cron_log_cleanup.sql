-- Заход 72 (v2.40): pg_cron пишет строку в cron.job_run_details на каждый запуск (каждые 30 с ≈ 2900/сутки) и сам их не чистит.
select cron.unschedule('cron-run-details-cleanup') where exists (select 1 from cron.job where jobname = 'cron-run-details-cleanup');
select cron.schedule('cron-run-details-cleanup', '17 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '2 days'$$);
