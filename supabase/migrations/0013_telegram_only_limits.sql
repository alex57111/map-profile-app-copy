-- Заход 80 (v2.48): закрытие анонимных аккаунтов на сервере + валидация и лимиты.
-- 1) assert_real_user(): только вход по Telegram (JWT is_anonymous = false). Анонимные сессии получают 'Telegram login required'.
-- 2) create_road_event: проверка координат/направления/лимита зоны/длины описания; обычный пользователь — не более 10 событий за 10 мин.
-- 3) confirm_event_relevant: журнал event_confirms; повтор одним пользователем по тому же событию чаще раза в 10 мин — тихо игнорируется.
-- 4) vote_on_event, report_presence: тот же запрет анонимов (остальная логика без изменений).
-- Откат: rollback/0013_telegram_only_limits_down.sql

create or replace function public.assert_real_user()
returns void
language plpgsql
stable
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Telegram login required';
  end if;
end;
$$;
revoke all on function public.assert_real_user() from public, anon;
grant execute on function public.assert_real_user() to authenticated;

create table if not exists public.event_confirms (
  event_id     uuid not null references public.road_events(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  confirmed_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table public.event_confirms enable row level security;
-- Политик нет намеренно: таблица закрыта для прямого доступа.

create or replace function public.create_road_event(
  p_type            text,
  p_lat             double precision,
  p_lng             double precision,
  p_description     text default null,
  p_heading         double precision default null,
  p_end_lat         double precision default null,
  p_end_lng         double precision default null,
  p_zone_limit_kmh  double precision default null
)
returns public.road_events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ttl_mins integer;
  v_row public.road_events;
  v_is_admin boolean;
begin
  perform public.assert_real_user();

  if p_type not in ('camera','police','accident','repair','danger','speed_zone') then
    raise exception 'Unknown event type: %', p_type;
  end if;

  -- Валидация входных данных (границы — физически возможные значения).
  if p_lat is null or p_lng is null
     or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid coordinates';
  end if;
  if (p_end_lat is not null and p_end_lat not between -90 and 90)
     or (p_end_lng is not null and p_end_lng not between -180 and 180) then
    raise exception 'Invalid end coordinates';
  end if;
  if p_heading is not null and p_heading not between 0 and 360 then
    raise exception 'Invalid heading';
  end if;
  if p_zone_limit_kmh is not null and p_zone_limit_kmh not between 1 and 200 then
    raise exception 'Invalid zone limit';
  end if;
  if p_description is not null and char_length(p_description) > 500 then
    raise exception 'Description too long';
  end if;

  -- Лимит создания: обычный пользователь — не более 10 событий за 10 минут (админ без лимита).
  select coalesce(is_admin, false) into v_is_admin from public.profiles where id = auth.uid();
  if not coalesce(v_is_admin, false)
     and (select count(*) from public.road_events
          where author_id = auth.uid() and created_at > now() - interval '10 minutes') >= 10 then
    raise exception 'Too many events';
  end if;

  -- Значения ttlMins из src/types/event.ts EVENT_TYPE_CONFIG — держать в синхроне.
  v_ttl_mins := case p_type
    when 'camera'     then null
    when 'police'     then 120
    when 'accident'   then 180
    when 'repair'     then 1440
    when 'danger'     then 360
    when 'speed_zone' then 360
  end;

  insert into public.road_events (
    author_id, type, lat, lng, description,
    positive_votes, negative_votes, expires_at, updated_at,
    heading, end_lat, end_lng, zone_limit_kmh
  ) values (
    auth.uid(), p_type, p_lat, p_lng, p_description,
    0, 0,
    case when v_ttl_mins is null then null else now() + (v_ttl_mins || ' minutes')::interval end,
    now(),
    p_heading, p_end_lat, p_end_lng, p_zone_limit_kmh
  )
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.confirm_event_relevant(p_event_id uuid)
returns public.road_events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text;
  v_ttl_mins integer;
  v_row public.road_events;
  v_last timestamptz;
  v_is_admin boolean;
begin
  perform public.assert_real_user();

  select type into v_type from public.road_events where id = p_event_id;
  if v_type is null then
    raise exception 'Event not found';
  end if;

  -- Один пользователь — одно продление одного события раз в 10 минут (тихо: возвращаем строку без изменений). Админ без лимита.
  select coalesce(is_admin, false) into v_is_admin from public.profiles where id = auth.uid();
  if not coalesce(v_is_admin, false) then
    select confirmed_at into v_last from public.event_confirms
      where event_id = p_event_id and user_id = auth.uid();
    if v_last is not null and v_last > now() - interval '10 minutes' then
      select * into v_row from public.road_events where id = p_event_id;
      return v_row;
    end if;
  end if;
  insert into public.event_confirms (event_id, user_id, confirmed_at)
    values (p_event_id, auth.uid(), now())
    on conflict (event_id, user_id) do update set confirmed_at = now();

  v_ttl_mins := case v_type
    when 'camera'     then null
    when 'police'     then 120
    when 'accident'   then 180
    when 'repair'     then 1440
    when 'danger'     then 360
    when 'speed_zone' then 360
  end;

  update public.road_events
  set
    expires_at = case when v_ttl_mins is null then null else now() + (v_ttl_mins || ' minutes')::interval end,
    updated_at = now(),
    negative_streak = 0
  where id = p_event_id
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.vote_on_event(
  p_event_id uuid,
  p_vote     boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean;
  v_recent_votes integer;
  v_prev boolean;
begin
  perform public.assert_real_user();

  select coalesce(is_admin, false) into v_is_admin
  from public.profiles where id = auth.uid();

  if v_is_admin then
    insert into public.event_votes (event_id, user_id, vote, created_at)
    values (p_event_id, auth.uid(), p_vote, now())
    on conflict (event_id, user_id) do update set vote = excluded.vote, created_at = now();

    if p_vote then
      update public.road_events set positive_votes = positive_votes + 1, negative_streak = 0
        where id = p_event_id;
    else
      update public.road_events
        set negative_votes = negative_votes + 1, negative_streak = negative_streak + 1,
            expires_at = now() - interval '1 minute'
        where id = p_event_id;
    end if;
    return;
  end if;

  -- Тихий лимит: не чаще 1 голоса в 30 с (на всех событиях). Ошибки нет —
  -- вызов молча игнорируется, попытка в журнал не пишется (окно не продлевается).
  if exists (
    select 1 from public.vote_rate_log
    where user_id = auth.uid() and created_at > now() - interval '30 seconds'
  ) then
    return;
  end if;

  select count(*) into v_recent_votes
  from public.vote_rate_log
  where user_id = auth.uid() and created_at > now() - interval '10 minutes';

  if v_recent_votes >= 20 then
    raise exception 'Too many votes, try again later';
  end if;

  insert into public.vote_rate_log (user_id) values (auth.uid());

  select vote into v_prev from public.event_votes
    where event_id = p_event_id and user_id = auth.uid();

  if found and v_prev = p_vote then
    return;
  end if;

  insert into public.event_votes (event_id, user_id, vote)
  values (p_event_id, auth.uid(), p_vote)
  on conflict (event_id, user_id) do update set vote = excluded.vote, created_at = now();

  if p_vote then
    update public.road_events set positive_votes = positive_votes + 1, negative_streak = 0
      where id = p_event_id;
  else
    update public.road_events
      set negative_votes = negative_votes + 1, negative_streak = negative_streak + 1
      where id = p_event_id;
    update public.road_events set expires_at = now() - interval '1 minute'
      where id = p_event_id and negative_streak >= 2;
  end if;
end;
$$;

create or replace function public.report_presence(
  p_lat double precision,
  p_lng double precision,
  p_heading double precision default 0,
  p_speed double precision default 0
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_real_user();
  if p_lat is null or p_lng is null
     or p_lat not between -90 and 90
     or p_lng not between -180 and 180 then
    raise exception 'Invalid request';
  end if;

  insert into public.user_presence (user_id, lat, lng, heading, speed, updated_at)
  values (auth.uid(), p_lat, p_lng, coalesce(p_heading, 0), coalesce(p_speed, 0), now())
  on conflict (user_id) do update
    set lat = excluded.lat, lng = excluded.lng,
        heading = excluded.heading, speed = excluded.speed,
        updated_at = now();

  -- Чистка: последняя позиция давно ушедших не хранится (≈ раз в 20 вызовов).
  if random() < 0.05 then
    delete from public.user_presence where updated_at < now() - interval '1 hour';
  end if;
end;
$$;
