-- Minimal stand-in for what a Supabase project provides
create role anon nologin; create role authenticated nologin; create role gateway login superuser;
create schema auth; create schema realtime; create schema cron;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, realtime, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
-- Supabase grants everything by default; reproduce it so the REVOKEs are really tested
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create table realtime.messages (id bigserial primary key, topic text, extension text, payload jsonb, event text, private boolean);
alter table realtime.messages enable row level security;
grant select, insert on realtime.messages to authenticated; grant usage on sequence realtime.messages_id_seq to authenticated;
create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as
  $$ select pg_notify('rt', jsonb_build_object('topic',topic,'event',event,'payload',payload,'private',private)::text) $$;
create table cron.jobs (name text primary key, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns int language sql as
  $$ insert into cron.jobs values (n,s,c) on conflict (name) do update set schedule=s, command=c; select 1 $$;
