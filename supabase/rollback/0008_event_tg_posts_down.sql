-- Откат 0008. Сообщения бота в группе останутся (удалятся только записи о них).
drop table if exists public.event_tg_posts;
drop table if exists public.geocode_cache;
