-- Откат 0010: останавливает планировщик и убирает функции/секрет. Расширения pg_net/pg_cron не удаляются.
-- Сначала откатите Edge Function notify-event на v6 (она не знает про tg_posts_due).
select cron.unschedule('notify-event-sync') where exists (select 1 from cron.job where jobname = 'notify-event-sync');
drop function if exists public.notify_cron_ok(text);
drop function if exists public.tg_posts_due(int);
delete from vault.secrets where name = 'notify_cron_secret';
