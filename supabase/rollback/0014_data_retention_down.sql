-- Откат 0014: убрать ежедневную очистку (уже удалённые данные не восстанавливаются).
select cron.unschedule('data-retention') where exists (select 1 from cron.job where jobname = 'data-retention');
drop function if exists public.data_retention();
