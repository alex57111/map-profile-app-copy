-- Manual rollback only after reverting the client to the 8-argument RPC.
drop function if exists public.create_road_event(text, double precision, double precision, text, double precision, double precision, double precision, double precision, uuid);
drop index if exists public.road_events_author_request_id_uidx;
alter table public.road_events drop column if exists client_request_id;
-- Restore the original 8-argument function body from migration 0013 before using this rollback.
