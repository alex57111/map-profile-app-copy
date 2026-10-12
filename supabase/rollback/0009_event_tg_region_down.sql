-- Откат 0009: удаляет данные о региональных сообщениях (сами сообщения в группе останутся).
alter table public.event_tg_posts
  drop column if exists region_code,
  drop column if exists region_thread_id,
  drop column if exists region_message_id;
