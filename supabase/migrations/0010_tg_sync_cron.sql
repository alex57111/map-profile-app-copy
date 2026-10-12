-- Заход 72 (v2.40): надёжное удаление сообщений бота. Раньше sync звал только клиент (открытие карты / свой голос),
-- поэтому сообщение о давно истёкшем событии висело, пока кто-нибудь не откроет приложение. Теперь sync зовёт ещё и планировщик.
-- Секрет планировщика создаётся ВНУТРИ БД (vault) и нигде не светится; Edge Function сверяет его через notify_cron_ok().

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Какие посты пора убирать: событие удалено или истекло. Порядок — старые первыми, без «заслона» из живых постов.
create or replace function public.tg_posts_due(p_limit int default 20)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (
    select p.event_id, p.chat_id, p.message_id, p.region_message_id, p.address, p.posted_at,
           e.type::text as type, e.lat, e.lng, (e.id is null) as ev_missing
    from public.event_tg_posts p
    left join public.road_events e on e.id = p.event_id
    where p.removed_at is null and p.message_id > 0
      and (e.id is null or (e.expires_at is not null and e.expires_at <= now()))
    order by p.posted_at
    limit greatest(p_limit, 1)
  ) x
$$;
revoke all on function public.tg_posts_due(int) from public, anon, authenticated;
grant execute on function public.tg_posts_due(int) to service_role;

-- Секрет планировщика (создаётся один раз).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'notify_cron_secret', 'pg_cron -> notify-event sync')
where not exists (select 1 from vault.secrets where name = 'notify_cron_secret');

create or replace function public.notify_cron_ok(p text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'notify_cron_secret' and decrypted_secret = p)
$$;
revoke all on function public.notify_cron_ok(text) from public, anon, authenticated;
grant execute on function public.notify_cron_ok(text) to service_role;

-- Каждые 30 секунд (pg_cron ≥ 1.5 понимает «N seconds»).
select cron.unschedule('notify-event-sync') where exists (select 1 from cron.job where jobname = 'notify-event-sync');
select cron.schedule('notify-event-sync', '30 seconds', $job$
  select net.http_post(
    url := 'https://rozkposfqotsgkoqqabm.supabase.co/functions/v1/notify-event',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notify_cron_secret')),
    body := '{"action":"sync"}'::jsonb,
    timeout_milliseconds := 10000)
$job$);
