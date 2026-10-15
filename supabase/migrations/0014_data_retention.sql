-- Заход 85 (v2.52): очистка растущих данных. Раз в сутки (03:27 UTC, pg_cron):
--   road_events, истёкшие более 3 суток назад (каскадом уходят event_votes и event_confirms; камеры с expires_at = NULL не трогаются);
--   vote_rate_log старше 2 суток (лимиты считают окна ≤ 10 минут);
--   event_tg_posts с removed_at старше 3 суток (сообщение уже убрано из Telegram).
-- Анонимные пользователи, geocode_cache и user_presence не затрагиваются (presence чистит report_presence).
-- Откат: rollback/0014_data_retention_down.sql
create or replace function public.data_retention()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_events int; v_rate int; v_posts int;
begin
  delete from public.road_events where expires_at is not null and expires_at < now() - interval '3 days';
  get diagnostics v_events = row_count;
  delete from public.vote_rate_log where created_at < now() - interval '2 days';
  get diagnostics v_rate = row_count;
  delete from public.event_tg_posts where removed_at is not null and removed_at < now() - interval '3 days';
  get diagnostics v_posts = row_count;
  return jsonb_build_object('events', v_events, 'vote_rate_log', v_rate, 'tg_posts', v_posts);
end;
$$;
revoke all on function public.data_retention() from public, anon, authenticated;

select cron.unschedule('data-retention') where exists (select 1 from cron.job where jobname = 'data-retention');
select cron.schedule('data-retention', '27 3 * * *', $$select public.data_retention()$$);
