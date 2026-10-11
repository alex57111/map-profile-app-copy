-- Заход 63: сообщения бота в Telegram-группе о новых событиях.
-- event_tg_posts хранит message_id, чтобы бот удалил именно это сообщение, когда событие
-- скрыто. Без FK на road_events: если строку события удалят, id сообщения не теряется.
-- Обе таблицы закрыты от клиентов (RLS без политик, прав у anon/authenticated нет):
-- пишет только Edge Function notify-event через service_role.

create table if not exists public.event_tg_posts (
  event_id   uuid primary key,
  chat_id    bigint not null,
  thread_id  integer,
  message_id bigint  not null,
  address    text,
  posted_at  timestamptz not null default now(),
  removed_at timestamptz
);
create index if not exists event_tg_posts_open_idx on public.event_tg_posts (posted_at) where removed_at is null;
alter table public.event_tg_posts enable row level security;
revoke all on public.event_tg_posts from anon, authenticated;

-- Кэш обратного геокодирования (Nominatim требует кэшировать). Ключ — координаты, округлённые до ~11 м.
create table if not exists public.geocode_cache (
  key        text primary key,
  address    text not null,
  created_at timestamptz not null default now()
);
alter table public.geocode_cache enable row level security;
revoke all on public.geocode_cache from anon, authenticated;
