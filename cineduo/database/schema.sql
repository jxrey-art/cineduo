-- ============================================================================
--  CinéDuo - database schema (Supabase / PostgreSQL)
--  Run the whole file once in: Supabase Dashboard > SQL Editor.
--  It is idempotent: running it again is safe.
--
--  Security model
--  * Every visitor is a Supabase *anonymous* user (role "authenticated").
--  * Tables have RLS enabled, no policy and no grant: clients cannot read or
--    write them directly.
--  * All access goes through the SECURITY DEFINER functions below, which check
--    room membership from auth.uid() (never from a client-supplied identity).
--  * Live updates are Realtime Broadcast messages emitted by the database on a
--    private channel "room:<room uuid>" that only room members can join.
-- ============================================================================

-- ---------------------------------------------------------------- tables -----
create table if not exists public.rooms (
  id                  uuid primary key default gen_random_uuid(),
  -- 122 random bits: this code is the invitation secret.
  room_code           text not null unique default replace(gen_random_uuid()::text, '-', ''),
  name                text not null check (char_length(name) between 1 and 60),
  youtube_video_id    text not null check (youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  video_title         text check (char_length(video_title) <= 200),
  visibility          text not null check (visibility in ('public', 'private')),
  creator_id          uuid not null,
  creator_nickname    text not null,
  playback_position   double precision not null default 0 check (playback_position >= 0),
  playback_status     text not null default 'paused' check (playback_status in ('playing', 'paused')),
  playback_updated_at timestamptz not null default clock_timestamp(),
  playback_seq        bigint not null default 0,
  created_at          timestamptz not null default now(),
  expires_at          timestamptz not null
);
create index if not exists rooms_expires_idx on public.rooms (expires_at);
create index if not exists rooms_public_idx on public.rooms (created_at desc) where visibility = 'public';

create table if not exists public.members (
  id        uuid primary key default gen_random_uuid(),
  room_id   uuid not null references public.rooms (id) on delete cascade,
  user_id   uuid not null,
  nickname  text not null check (char_length(nickname) between 2 and 24),
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default clock_timestamp(),
  left_at   timestamptz,
  unique (room_id, user_id)
);
create unique index if not exists members_nickname_idx
  on public.members (room_id, lower(nickname)) where left_at is null;
create index if not exists members_presence_idx
  on public.members (room_id, last_seen) where left_at is null;

create table if not exists public.messages (
  id         bigint generated always as identity primary key,
  room_id    uuid not null references public.rooms (id) on delete cascade,
  member_id  uuid not null references public.members (id) on delete cascade,
  nickname   text not null,
  client_id  uuid not null,
  content    text not null check (char_length(content) between 1 and 500),
  created_at timestamptz not null default clock_timestamp(),
  unique (member_id, client_id)
);
create index if not exists messages_room_idx on public.messages (room_id, id desc);

create table if not exists public.playback_events (
  event_id   uuid primary key,
  room_id    uuid not null references public.rooms (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists playback_events_room_idx on public.playback_events (room_id);

create table if not exists public.rate_limits (
  user_id      uuid not null,
  bucket       text not null,
  window_start timestamptz not null default clock_timestamp(),
  hits         int not null default 0,
  primary key (user_id, bucket)
);

alter table public.rooms           enable row level security;
alter table public.members         enable row level security;
alter table public.messages        enable row level security;
alter table public.playback_events enable row level security;
alter table public.rate_limits     enable row level security;
revoke all on public.rooms, public.members, public.messages,
              public.playback_events, public.rate_limits from anon, authenticated;

-- ------------------------------------------------------- internal helpers ----
-- Presence timeout: 30 s without heartbeat = disconnected.
-- Grace period: 150 s after the last member is gone.
create or replace function public.cd_presence_timeout() returns interval
  language sql immutable set search_path = '' as $$ select interval '30 seconds' $$;
create or replace function public.cd_grace() returns interval
  language sql immutable set search_path = '' as $$ select interval '150 seconds' $$;

create or replace function public.cd_uid() returns uuid
  language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  return auth.uid();
end $$;

create or replace function public.cd_rate(p_bucket text, p_max int, p_window interval) returns void
  language plpgsql security definer set search_path = '' as $$
declare v_hits int;
begin
  insert into public.rate_limits as r (user_id, bucket, window_start, hits)
  values (public.cd_uid(), p_bucket, clock_timestamp(), 1)
  on conflict (user_id, bucket) do update set
    hits = case when r.window_start < clock_timestamp() - p_window then 1 else r.hits + 1 end,
    window_start = case when r.window_start < clock_timestamp() - p_window then clock_timestamp() else r.window_start end
  returning hits into v_hits;
  if v_hits > p_max then raise exception 'RATE_LIMITED'; end if;
end $$;

create or replace function public.cd_nickname(p text) returns text
  language plpgsql immutable set search_path = '' as $$
declare v text := btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
begin
  if char_length(v) < 2 or char_length(v) > 24 or v !~ '^[[:alnum:] _.''-]+$' then
    raise exception 'INVALID_NICKNAME';
  end if;
  return v;
end $$;

create or replace function public.cd_playback(r public.rooms) returns jsonb
  language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'status', r.playback_status,
    'position', r.playback_position,
    'updated_at', extract(epoch from r.playback_updated_at) * 1000,
    'seq', r.playback_seq,
    'server_time', extract(epoch from clock_timestamp()) * 1000)
$$;

create or replace function public.cd_members(p_room uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nickname', nickname) order by joined_at), '[]'::jsonb)
  from public.members
  where room_id = p_room and left_at is null
    and last_seen > clock_timestamp() - public.cd_presence_timeout()
$$;

create or replace function public.cleanup_expired_rooms() returns int
  language plpgsql security definer set search_path = '' as $$
declare v_count int;
begin
  -- members, messages and events are removed by ON DELETE CASCADE
  delete from public.rooms where id in (
    select id from public.rooms where expires_at <= clock_timestamp() for update skip locked);
  get diagnostics v_count = row_count;
  delete from public.rate_limits where window_start < clock_timestamp() - interval '1 day';
  return v_count;
end $$;

-- Returns the caller's membership, refreshes presence and keeps the room alive.
create or replace function public.cd_touch(p_room uuid) returns public.members
  language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public.cd_uid();
  r public.rooms;
  m public.members;
  v_returning boolean;
begin
  select * into r from public.rooms where id = p_room and expires_at > clock_timestamp() for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  select * into m from public.members where room_id = p_room and user_id = v_uid;
  if not found then raise exception 'NOT_A_MEMBER'; end if;

  v_returning := m.left_at is not null or m.last_seen <= clock_timestamp() - public.cd_presence_timeout();
  if v_returning then
    -- Someone may have taken the nickname while this member was away.
    if exists (select 1 from public.members o where o.room_id = p_room and o.id <> m.id
               and o.left_at is null and lower(o.nickname) = lower(m.nickname)) then
      m.nickname := left(m.nickname, 19) || ' ' || left(m.id::text, 4);
    end if;
  end if;

  update public.members set last_seen = clock_timestamp(), left_at = null, nickname = m.nickname
   where id = m.id returning * into m;
  update public.rooms
     set expires_at = clock_timestamp() + public.cd_presence_timeout() + public.cd_grace()
   where id = p_room;
  return m;
end $$;

-- ------------------------------------------------------------ public API -----
create or replace function public.create_room(
  p_video_id text, p_nickname text, p_visibility text,
  p_name text default null, p_title text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := public.cd_uid();
  v_nick text := public.cd_nickname(p_nickname);
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]+', ' ', 'g'));
  r public.rooms;
begin
  if p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{11}$' then raise exception 'INVALID_VIDEO'; end if;
  if p_visibility is null or p_visibility not in ('public', 'private') then raise exception 'INVALID_VISIBILITY'; end if;
  if char_length(v_name) > 60 then raise exception 'INVALID_NAME'; end if;
  perform public.cleanup_expired_rooms();
  perform public.cd_rate('create', 5, interval '10 minutes');
  if v_name = '' then v_name := v_nick; end if;

  insert into public.rooms (name, youtube_video_id, video_title, visibility, creator_id, creator_nickname, expires_at)
  values (v_name, p_video_id, nullif(left(btrim(coalesce(p_title, '')), 200), ''), p_visibility, v_uid, v_nick,
          clock_timestamp() + public.cd_presence_timeout() + public.cd_grace())
  returning * into r;
  insert into public.members (room_id, user_id, nickname) values (r.id, v_uid, v_nick);
  return jsonb_build_object('room_code', r.room_code);
end $$;

-- Minimal information needed before joining. Knowing the code is the invitation.
create or replace function public.room_preview(p_code text) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare r public.rooms; v_nick text;
begin
  select * into r from public.rooms where room_code = p_code and expires_at > clock_timestamp();
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  select nickname into v_nick from public.members where room_id = r.id and user_id = auth.uid();
  return jsonb_build_object('name', r.name, 'video_title', r.video_title,
                            'visibility', r.visibility, 'my_nickname', v_nick);
end $$;

create or replace function public.join_room(p_code text, p_nickname text) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := public.cd_uid();
  v_nick text;
  r public.rooms;
  m public.members;
begin
  perform public.cd_rate('join', 30, interval '1 minute');
  select * into r from public.rooms where room_code = p_code and expires_at > clock_timestamp() for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;

  select * into m from public.members where room_id = r.id and user_id = v_uid;
  if not found then
    v_nick := public.cd_nickname(p_nickname);
    if (select count(*) from public.members where room_id = r.id and left_at is null
          and last_seen > clock_timestamp() - public.cd_presence_timeout()) >= 50 then
      raise exception 'ROOM_FULL';
    end if;
    -- release nicknames held by disconnected members
    update public.members set left_at = clock_timestamp()
     where room_id = r.id and left_at is null and lower(nickname) = lower(v_nick)
       and last_seen <= clock_timestamp() - public.cd_presence_timeout();
    if exists (select 1 from public.members where room_id = r.id and left_at is null
               and lower(nickname) = lower(v_nick)) then
      raise exception 'NICKNAME_TAKEN';
    end if;
    insert into public.members (room_id, user_id, nickname, left_at)
    values (r.id, v_uid, v_nick, null) returning * into m;
    update public.rooms
       set expires_at = clock_timestamp() + public.cd_presence_timeout() + public.cd_grace()
     where id = r.id;
  else
    m := public.cd_touch(r.id);
  end if;

  return jsonb_build_object(
    'room', jsonb_build_object('id', r.id, 'room_code', r.room_code, 'name', r.name,
              'video_id', r.youtube_video_id, 'video_title', r.video_title,
              'visibility', r.visibility, 'creator_nickname', r.creator_nickname),
    'me', jsonb_build_object('id', m.id, 'nickname', m.nickname),
    'members', public.cd_members(r.id),
    'playback', public.cd_playback(r));
end $$;

-- Heartbeat + authoritative state. Called every few seconds by each member.
create or replace function public.sync_room(p_room uuid) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare m public.members; r public.rooms;
begin
  m := public.cd_touch(p_room);
  select * into r from public.rooms where id = p_room;
  return jsonb_build_object('playback', public.cd_playback(r), 'members', public.cd_members(p_room),
                            'me', jsonb_build_object('id', m.id, 'nickname', m.nickname));
end $$;

create or replace function public.control_playback(
  p_room uuid, p_action text, p_position double precision, p_event_id uuid, p_base_seq bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.rooms;
  v_now timestamptz;
  v_current double precision;
  v_pos double precision;
  v_status text;
begin
  if p_action is null or p_action not in ('play', 'pause', 'seek') then raise exception 'INVALID_ACTION'; end if;
  if p_event_id is null or p_base_seq is null then raise exception 'INVALID_ACTION'; end if;
  if p_position is not null and not (p_position >= 0 and p_position <= 172800) then raise exception 'INVALID_POSITION'; end if;
  if p_action = 'seek' and p_position is null then raise exception 'INVALID_POSITION'; end if;

  perform public.cd_touch(p_room);                      -- membership check + row lock
  perform public.cd_rate('control', 20, interval '5 seconds');
  select * into r from public.rooms where id = p_room;  -- locked by cd_touch

  if exists (select 1 from public.playback_events where event_id = p_event_id) then
    return jsonb_build_object('accepted', false, 'reason', 'duplicate', 'playback', public.cd_playback(r));
  end if;
  -- Simultaneous commands: the first one to reach the server wins; the others
  -- were issued against an outdated state and are rejected.
  if p_base_seq <> r.playback_seq then
    return jsonb_build_object('accepted', false, 'reason', 'stale', 'playback', public.cd_playback(r));
  end if;

  v_now := clock_timestamp();
  v_current := r.playback_position + case when r.playback_status = 'playing'
                 then extract(epoch from (v_now - r.playback_updated_at)) else 0 end;
  v_status := r.playback_status;
  v_pos := v_current;

  if p_action = 'play' then
    v_status := 'playing';
    -- an explicit position is only used to restart a finished video
    v_pos := coalesce(p_position, v_current);
  elsif p_action = 'pause' then
    v_status := 'paused';
    if p_position is not null and abs(p_position - v_current) <= 3 then v_pos := p_position; end if;
  else
    v_pos := p_position;
  end if;

  if p_action <> 'seek' and v_status = r.playback_status and p_position is null then
    return jsonb_build_object('accepted', false, 'reason', 'noop', 'playback', public.cd_playback(r));
  end if;

  insert into public.playback_events (event_id, room_id) values (p_event_id, p_room);
  delete from public.playback_events where room_id = p_room and created_at < now() - interval '10 minutes';
  update public.rooms set playback_status = v_status, playback_position = v_pos,
         playback_updated_at = v_now, playback_seq = playback_seq + 1
   where id = p_room returning * into r;
  return jsonb_build_object('accepted', true, 'playback', public.cd_playback(r));
end $$;

create or replace function public.send_message(p_room uuid, p_content text, p_client_id uuid)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m public.members;
  msg public.messages;
  v text := btrim(regexp_replace(coalesce(p_content, ''), '[\x01-\x1F\x7F]+', ' ', 'g'));
begin
  if char_length(v) < 1 or char_length(v) > 500 then raise exception 'INVALID_MESSAGE'; end if;
  if p_client_id is null then raise exception 'INVALID_MESSAGE'; end if;
  m := public.cd_touch(p_room);

  select * into msg from public.messages where member_id = m.id and client_id = p_client_id;
  if not found then
    perform public.cd_rate('chat', 6, interval '10 seconds');
    if exists (select 1 from public.messages where member_id = m.id and content = v
               and created_at > clock_timestamp() - interval '3 seconds') then
      raise exception 'DUPLICATE_MESSAGE';
    end if;
    insert into public.messages (room_id, member_id, nickname, client_id, content)
    values (p_room, m.id, m.nickname, p_client_id, v) returning * into msg;
  end if;
  return jsonb_build_object('id', msg.id, 'member_id', msg.member_id, 'nickname', msg.nickname,
                            'content', msg.content, 'created_at', msg.created_at);
end $$;

create or replace function public.get_messages(p_room uuid) returns jsonb
  language plpgsql security definer set search_path = '' as $$
begin
  perform public.cd_touch(p_room);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'member_id', t.member_id, 'nickname', t.nickname,
                     'content', t.content, 'created_at', t.created_at) order by t.id)
    from (select * from public.messages where room_id = p_room order by id desc limit 100) t
  ), '[]'::jsonb);
end $$;

-- Explicit leave or page closing. The room is NOT deleted here: if nobody else
-- is present, the 150 s grace period starts now.
create or replace function public.leave_room(p_room uuid) returns void
  language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public.cd_uid(); v_last timestamptz;
begin
  perform 1 from public.rooms where id = p_room for update;
  update public.members set left_at = clock_timestamp()
   where room_id = p_room and user_id = v_uid and left_at is null;
  if not found then return; end if;

  select max(last_seen) into v_last from public.members
   where room_id = p_room and left_at is null
     and last_seen > clock_timestamp() - public.cd_presence_timeout();
  update public.rooms set expires_at = greatest(
      clock_timestamp() + public.cd_grace(),
      coalesce(v_last + public.cd_presence_timeout() + public.cd_grace(), '-infinity'::timestamptz))
   where id = p_room and expires_at > clock_timestamp();
end $$;

create or replace function public.list_public_rooms(p_search text default '', p_status text default 'all')
  returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return coalesce((
    select jsonb_agg(to_jsonb(t) order by t.viewers desc, t.created_at desc)
    from (
      select r.room_code, r.name, r.creator_nickname, r.video_title, r.youtube_video_id as video_id,
             r.playback_status, r.created_at, c.viewers
      from public.rooms r
      join lateral (
        select count(*)::int as viewers from public.members m
        where m.room_id = r.id and m.left_at is null
          and m.last_seen > clock_timestamp() - public.cd_presence_timeout()
      ) c on c.viewers > 0
      where r.visibility = 'public' and r.expires_at > clock_timestamp()
        and (p_status is null or p_status = 'all' or r.playback_status = p_status)
        and (coalesce(btrim(p_search), '') = ''
             or strpos(lower(r.name || ' ' || r.creator_nickname || ' ' || coalesce(r.video_title, '')),
                       lower(btrim(left(p_search, 100)))) > 0)
      order by c.viewers desc, r.created_at desc
      limit 60
    ) t
  ), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------ privileges -----
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in (
             'cd_presence_timeout','cd_grace','cd_uid','cd_rate','cd_nickname','cd_playback','cd_members',
             'cd_touch','cleanup_expired_rooms','create_room','room_preview','join_room','sync_room',
             'control_playback','send_message','get_messages','leave_room','list_public_rooms')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

grant execute on function
  public.create_room(text, text, text, text, text), public.join_room(text, text),
  public.sync_room(uuid), public.control_playback(uuid, text, double precision, uuid, bigint),
  public.send_message(uuid, text, uuid), public.get_messages(uuid), public.leave_room(uuid)
  to authenticated;
grant execute on function public.room_preview(text), public.list_public_rooms(text, text)
  to anon, authenticated;

-- ----------------------------------------------------- realtime broadcast ----
create or replace function public.cd_broadcast() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'rooms' then
    perform realtime.send(public.cd_playback(new), 'playback', 'room:' || new.id::text, true);
  elsif tg_table_name = 'messages' then
    perform realtime.send(jsonb_build_object('id', new.id, 'member_id', new.member_id,
      'nickname', new.nickname, 'content', new.content, 'created_at', new.created_at),
      'message', 'room:' || new.room_id::text, true);
  else
    perform realtime.send('{}'::jsonb, 'members', 'room:' || new.room_id::text, true);
  end if;
  return null;
end $$;
revoke all on function public.cd_broadcast() from public, anon, authenticated;

drop trigger if exists cd_rooms_playback on public.rooms;
create trigger cd_rooms_playback after update of playback_seq on public.rooms
  for each row when (old.playback_seq is distinct from new.playback_seq)
  execute function public.cd_broadcast();

drop trigger if exists cd_messages_new on public.messages;
create trigger cd_messages_new after insert on public.messages
  for each row execute function public.cd_broadcast();

drop trigger if exists cd_members_new on public.members;
create trigger cd_members_new after insert on public.members
  for each row execute function public.cd_broadcast();

drop trigger if exists cd_members_changed on public.members;
create trigger cd_members_changed after update on public.members
  for each row when ((old.left_at is null) <> (new.left_at is null) or old.nickname <> new.nickname)
  execute function public.cd_broadcast();

-- ------------------------------------------- private channel authorization ----
create or replace function public.cd_can_listen(p_topic text) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m
                 where m.user_id = auth.uid() and 'room:' || m.room_id::text = p_topic)
$$;
revoke all on function public.cd_can_listen(text) from public, anon;
grant execute on function public.cd_can_listen(text) to authenticated;

drop policy if exists "cineduo members receive" on realtime.messages;
create policy "cineduo members receive" on realtime.messages for select to authenticated
  using (realtime.messages.extension in ('broadcast', 'presence')
         and public.cd_can_listen((select realtime.topic())));

-- Members may only publish presence. Playback and chat events can only come
-- from the database, so a client cannot forge them.
drop policy if exists "cineduo members presence" on realtime.messages;
create policy "cineduo members presence" on realtime.messages for insert to authenticated
  with check (realtime.messages.extension = 'presence'
              and public.cd_can_listen((select realtime.topic())));

-- ----------------------------------------------------- scheduled cleanup -----
create extension if not exists pg_cron;
select cron.schedule('cineduo-cleanup', '30 seconds', 'select public.cleanup_expired_rooms()');
