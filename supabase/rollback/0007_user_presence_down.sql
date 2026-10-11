-- Откат миграции 0007 (присутствие пользователей). Удаляет таблицу user_presence
-- вместе со всеми сохранёнными позициями. Клиенты при этом получат ошибки RPC
-- (тихие, раз в сессию в Sentry) — перед откатом откатить и клиентский код (v2.24 и новее).
drop function if exists public.get_online_users();
drop function if exists public.remove_presence();
drop function if exists public.report_presence(double precision, double precision, double precision, double precision);
drop table if exists public.user_presence;
