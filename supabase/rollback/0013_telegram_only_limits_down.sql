-- Откат 0013: функции как до миграции (0001 / 0012 / 0007), без запрета анонимов и лимитов; журнал и helper удаляются.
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
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if p_type not in ('camera','police','accident','repair','danger','speed_zone') then
    raise exception 'Unknown event type: %', p_type;
  end if;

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
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select type into v_type from public.road_events where id = p_event_id;
  if v_type is null then
    raise exception 'Event not found';
  end if;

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
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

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
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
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

drop function if exists public.assert_real_user();
drop table if exists public.event_confirms;
