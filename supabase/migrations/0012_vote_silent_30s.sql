-- Заход 73 (v2.42): обычный пользователь может голосовать не чаще 1 раза в 30 с,
-- без исключения и без предупреждения (вызов молча игнорируется). Админ — без лимита.
-- Меняется только функция vote_on_event. Откат: rollback/0012_vote_silent_30s_down.sql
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

grant execute on function public.vote_on_event(uuid, boolean) to authenticated;
