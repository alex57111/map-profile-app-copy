-- Заход 64 (v2.39): дублирование сообщений бота в тему своей области.
-- Общая тема (thread_id/message_id) работает как раньше; региональное сообщение хранится рядом.
-- Все колонки необязательные: старые строки и события вне 5 областей остаются как есть.
alter table public.event_tg_posts
  add column if not exists region_code       text,
  add column if not exists region_thread_id  integer,
  add column if not exists region_message_id bigint;
