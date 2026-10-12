select cron.unschedule('cron-run-details-cleanup') where exists (select 1 from cron.job where jobname = 'cron-run-details-cleanup');
