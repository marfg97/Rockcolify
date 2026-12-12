-- SETLIST Phase 1: additive data-model foundation
-- Apply in one transaction. Existing tables and legacy columns remain in place.
begin;

create table if not exists public.guests (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  nickname varchar(50),
  joined_at timestamptz default now(),
  user_id uuid
);

alter table public.guests
  add column if not exists user_id uuid,
  add column if not exists nickname varchar(50),
  add column if not exists joined_at timestamptz default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname='guests_room_user_unique'
      and conrelid='public.guests'::regclass
  ) then
    alter table public.guests
      add constraint guests_room_user_unique unique(room_id,user_id);
  end if;
end $$;

create table if not exists public.hosts (
  id uuid primary key default gen_random_uuid(),
  spotify_user_id varchar(255) unique not null,
  access_token text not null,
  refresh_token text,
  token_expires_at timestamptz not null,
  created_at timestamptz default now()
);

alter table public.hosts
  add column if not exists user_id uuid,
  add column if not exists updated_at timestamptz default now();

create extension if not exists pgcrypto with schema extensions;

alter table public.rooms
  add column if not exists owner_user_id uuid references auth.users(id) on delete restrict,
  add column if not exists invite_token uuid not null default gen_random_uuid(),
  add column if not exists status text not null default 'active',
  add column if not exists closed_at timestamptz;

-- These legacy identifiers are no longer populated by the new room model.
-- Retain the columns for transition compatibility, but do not fabricate values.
alter table public.rooms alter column host_id drop not null;
alter table public.rooms alter column code drop not null;

-- Compatibility alias consumed by the current app. owner_user_id remains canonical.
alter table public.rooms add column if not exists owner_id uuid;
update public.rooms set owner_id = owner_user_id where owner_id is distinct from owner_user_id;

create or replace function public.sync_room_owner_alias()
returns trigger language plpgsql set search_path = pg_catalog
as $$
begin
  new.owner_id := new.owner_user_id;
  return new;
end;
$$;
revoke all on function public.sync_room_owner_alias() from public, anon, authenticated;
drop trigger if exists setlist_sync_room_owner_alias on public.rooms;
create trigger setlist_sync_room_owner_alias
before insert or update of owner_user_id on public.rooms
for each row execute function public.sync_room_owner_alias();

create unique index if not exists rooms_invite_token_key on public.rooms(invite_token);
create index if not exists rooms_owner_user_id_idx on public.rooms(owner_user_id);
alter table public.rooms drop constraint if exists rooms_status_check;
-- Reconcile legacy room state before enforcing the new status model. Keep an
-- existing closed_at value; otherwise use the legacy room creation time.
update public.rooms
set status='closed',
    closed_at=coalesce(closed_at,created_at,now())
where is_active=false;
alter table public.rooms add constraint rooms_status_check check (status in ('active','closed'));

create table if not exists public.room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  role text not null default 'MEMBER' check (role in ('OWNER','MEMBER')),
  joined_at timestamptz not null default now(),
  left_at timestamptz
);
create unique index if not exists room_members_one_active_user
  on public.room_members(room_id,user_id) where left_at is null;
create unique index if not exists room_members_one_active_owner
  on public.room_members(room_id) where left_at is null and role='OWNER';
create index if not exists room_members_user_active_idx
  on public.room_members(user_id,room_id) where left_at is null;

create table if not exists public.songs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 300),
  artist text not null check (char_length(btrim(artist)) between 1 and 300),
  album text,
  artwork_url text,
  duration_ms integer check (duration_ms is null or duration_ms > 0),
  created_at timestamptz not null default now()
);
create table if not exists public.song_provider_ids (
  id uuid primary key default gen_random_uuid(),
  song_id uuid not null references public.songs(id) on delete cascade,
  provider text not null check (char_length(btrim(provider)) between 1 and 40),
  provider_track_id text not null check (char_length(btrim(provider_track_id)) > 0),
  provider_uri text,
  unique(provider,provider_track_id)
);

alter table public.queue_items
  add column if not exists song_id uuid references public.songs(id) on delete set null,
  add column if not exists added_by_member_id uuid references public.room_members(id) on delete set null,
  add column if not exists queue_position bigint;
-- songs is canonical. Legacy denormalized metadata remains available but nullable.
alter table public.queue_items alter column title drop not null;
alter table public.queue_items alter column artist drop not null;
alter table public.queue_items alter column duration_ms drop not null;
alter table public.queue_items alter column spotify_track_id drop not null;
alter table public.queue_items alter column spotify_uri drop not null;

-- Preserve any existing position or creation ordering where available, with the
-- row UUID as a deterministic tie-breaker. Number all rows per room before adding
-- the active-queue uniqueness index.
do $$
declare v_order text := '';
begin
  if exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='queue_items' and column_name='queue_position') then
    v_order := 'q.queue_position nulls last, ';
  end if;
  if exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='queue_items' and column_name='created_at') then
    v_order := v_order || 'q.created_at nulls last, ';
  elsif exists(select 1 from information_schema.columns where table_schema='public'
      and table_name='queue_items' and column_name='added_at') then
    v_order := v_order || 'q.added_at nulls last, ';
  end if;
  v_order := v_order || 'q.id';
  execute format($sql$
    with ranked as (
      select q.id, row_number() over (partition by q.room_id order by %s) as new_position
      from public.queue_items q
    )
    update public.queue_items target
      set queue_position=ranked.new_position
      from ranked where target.id=ranked.id
  $sql$,v_order);
end $$;
-- Position assignment is mandatory; clients cannot write directly and the
-- suggestion RPC serializes on the room row before choosing max(position)+1.
alter table public.queue_items alter column queue_position drop default;
alter table public.queue_items alter column queue_position set not null;

-- Remove only Spotify-specific partial uniqueness and the known duration/status checks.
drop index if exists public.queue_items_unique_pending_spotify_track;
drop index if exists public.queue_items_room_pending_spotify_track_key;
do $$
declare v_index record;
begin
  -- The legacy index name was not documented; remove only a queue_items index
  -- whose definition is specifically tied to Spotify track uniqueness.
  for v_index in
    select n.nspname as schema_name, c.relname as index_name
    from pg_class c
    join pg_namespace n on n.oid=c.relnamespace
    join pg_index i on i.indexrelid=c.oid 
    where i.indrelid='public.queue_items'::regclass
      and pg_get_indexdef(c.oid) ilike '%spotify%'
      and pg_get_expr(i.indpred,i.indrelid) ilike '%pending%'
  loop
    execute format('drop index %I.%I',v_index.schema_name,v_index.index_name);
  end loop;
end $$;
alter table public.queue_items drop constraint if exists queue_items_duration_check;
alter table public.queue_items drop constraint if exists queue_items_status_check;
do $$
declare v_constraint record;
begin
  -- Constraint names vary across installations. Remove only legacy checks whose
  -- definitions constrain queue duration or queue status.
  for v_constraint in
    select conname from pg_constraint
    where conrelid='public.queue_items'::regclass and contype='c'
      and (pg_get_constraintdef(oid) ilike '%duration_ms%'
        or pg_get_constraintdef(oid) ilike '%status%')
  loop
    execute format('alter table public.queue_items drop constraint %I',v_constraint.conname);
  end loop;
end $$;
update public.queue_items set status='PENDING' where status is null;
alter table public.queue_items alter column status set default 'PENDING';
alter table public.queue_items alter column status set not null;
alter table public.queue_items add constraint queue_items_status_check
  check (status in ('PENDING','QUEUED','PLAYED','REMOVED'));
create index if not exists queue_items_room_position_idx
  on public.queue_items(room_id,queue_position,id);
create unique index if not exists queue_items_room_position_key
  on public.queue_items(room_id,queue_position) where status in ('PENDING','QUEUED');

alter table public.votes
  add column if not exists member_id uuid references public.room_members(id) on delete cascade;
alter table public.votes alter column guest_id drop not null;
create unique index if not exists votes_item_member_key
  on public.votes(queue_item_id,member_id) where member_id is not null;

-- Ensure member changes are available to the existing Realtime subscription.
-- Fail clearly if the expected Supabase publication is missing; do not try to
-- add a table already present directly or through a FOR ALL TABLES publication.
do $$
begin
  if not exists(select 1 from pg_publication where pubname='supabase_realtime') then
    raise exception 'Required publication supabase_realtime does not exist';
  end if;
  if not exists(select 1 from pg_publication_tables
      where pubname='supabase_realtime' and schemaname='public' and tablename='room_members') then
    execute 'alter publication supabase_realtime add table public.room_members';
  end if;
end $$;

-- Keep legacy policies from becoming an RLS bypass. These policies only expose rows
-- to authenticated identities represented by an active membership in that room.
-- This SECURITY DEFINER predicate avoids recursive room_members RLS evaluation.
-- It reveals only whether the caller is an active member of the supplied room.
create or replace function public.is_active_room_member(p_room_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, auth
as $$
  select exists (
    select 1 from public.room_members m
    where m.room_id = p_room_id and m.user_id = auth.uid() and m.left_at is null
  );
$$;
revoke all on function public.is_active_room_member(uuid) from public, anon, authenticated;
grant execute on function public.is_active_room_member(uuid) to authenticated;

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.songs enable row level security;
alter table public.song_provider_ids enable row level security;
alter table public.queue_items enable row level security;
alter table public.votes enable row level security;
alter table public.guests enable row level security;
alter table public.hosts enable row level security;

drop policy if exists setlist_rooms_member_read on public.rooms;
create policy setlist_rooms_member_read on public.rooms for select to authenticated
using (public.is_active_room_member(id));
drop policy if exists setlist_members_room_read on public.room_members;
create policy setlist_members_room_read on public.room_members for select to authenticated
using (public.is_active_room_member(room_id));
drop policy if exists setlist_songs_room_read on public.songs;
create policy setlist_songs_room_read on public.songs for select to authenticated
using (exists (select 1 from public.queue_items q where q.song_id=songs.id and public.is_active_room_member(q.room_id)));
drop policy if exists setlist_provider_ids_room_read on public.song_provider_ids;
create policy setlist_provider_ids_room_read on public.song_provider_ids for select to authenticated
using (exists (select 1 from public.queue_items q where q.song_id=song_provider_ids.song_id and public.is_active_room_member(q.room_id)));
drop policy if exists setlist_queue_member_read on public.queue_items;
create policy setlist_queue_member_read on public.queue_items for select to authenticated
using (public.is_active_room_member(room_id));
drop policy if exists setlist_votes_member_read on public.votes;
create policy setlist_votes_member_read on public.votes for select to authenticated
using (exists (select 1 from public.queue_items q where q.id=votes.queue_item_id and public.is_active_room_member(q.room_id)));

-- No direct client writes. Anonymous Auth users use the authenticated database role,
-- while unauthenticated anon requests receive no table privileges.
revoke all on public.rooms, public.room_members, public.songs, public.song_provider_ids,
  public.queue_items, public.votes from public, anon, authenticated;
-- hosts contains provider credentials. Keep it inaccessible through client roles.
revoke all on public.hosts from public, anon, authenticated;
grant select on public.rooms, public.room_members, public.songs,
  public.song_provider_ids, public.queue_items, public.votes to authenticated;

create or replace function public.create_room(p_name text,p_display_name text)
returns table(room_id uuid,invite_token uuid)
language plpgsql security definer
set search_path = pg_catalog, auth
as $$
declare v_user uuid := auth.uid(); v_room uuid; v_token uuid;
begin
  if v_user is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
    raise exception 'OWNER_ACCOUNT_REQUIRED';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    raise exception 'INVALID_ROOM_NAME';
  end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 40 then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;
  insert into public.rooms(name,owner_user_id,owner_id,invite_token,status,is_active)
  values(btrim(p_name),v_user,v_user,gen_random_uuid(),'active',true)
  returning id,rooms.invite_token into v_room,v_token;
  insert into public.room_members(room_id,user_id,display_name,role)
  values(v_room,v_user,btrim(p_display_name),'OWNER');
  return query select v_room,v_token;
end $$;

create or replace function public.join_room_by_invite(p_invite_token uuid,p_display_name text)
returns table(room_id uuid,room_name text,room_status text,member_role text)
language plpgsql security definer set search_path = pg_catalog, auth
as $$
declare v_user uuid; v_room public.rooms%rowtype; v_role text;
begin
  select * into v_room
    from public.rooms r where r.invite_token=p_invite_token for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if v_room.status <> 'active' then raise exception 'ROOM_CLOSED'; end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 40 then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;
  v_user := auth.uid();
  if v_user is null then raise exception 'AUTH_REQUIRED'; end if;
  insert into public.room_members(room_id,user_id,display_name,role)
  values(v_room.id,v_user,btrim(p_display_name),case when v_room.owner_user_id=v_user then 'OWNER' else 'MEMBER' end)
  on conflict (room_id,user_id) where left_at is null
  do update set display_name=excluded.display_name
  returning role into v_role;

  insert into public.guests(room_id,user_id,nickname,joined_at)
  values(v_room.id,v_user,btrim(p_display_name),now())
  on conflict (room_id,user_id)
  do update set nickname=excluded.nickname,joined_at=now();

  return query select v_room.id,v_room.name,v_room.status,v_role;
end $$;

create or replace function public.close_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, auth
as $$
begin
  if not exists(select 1 from public.rooms r where r.id=p_room_id and r.owner_user_id=auth.uid()) then
    raise exception 'OWNER_REQUIRED';
  end if;
  update public.rooms set status='closed',is_active=false,
    closed_at=coalesce(closed_at,now()) where id=p_room_id;
end $$;

create or replace function public.leave_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, auth
as $$
begin
  if exists(select 1 from public.rooms r where r.id=p_room_id and r.owner_user_id=auth.uid()) then
    raise exception 'OWNER_MUST_CLOSE_ROOM';
  end if;
  update public.room_members set left_at=now()
    where room_id=p_room_id and user_id=auth.uid() and left_at is null;
end $$;

-- Suggestions and votes are written through the authenticated identity's active
-- membership. This accepts both registered and anonymous Auth UUIDs.
create or replace function public.suggest_song(
  p_room_id uuid,p_title text,p_artist text,p_album text default null,
  p_artwork_url text default null,p_duration_ms integer default null
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, auth
as $$
declare v_member uuid; v_song uuid; v_position bigint; v_room_status text;
begin
  -- Take the room lock before reading status or checking membership. close_room's
  -- UPDATE takes the same row lock, so it cannot close the room mid-suggestion.
  select r.status into v_room_status
    from public.rooms r where r.id=p_room_id for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if v_room_status <> 'active' then raise exception 'ROOM_CLOSED'; end if;

  select m.id into v_member from public.room_members m
  where m.room_id=p_room_id and m.user_id=auth.uid() and m.left_at is null;
  if v_member is null then raise exception 'ROOM_MEMBERSHIP_REQUIRED'; end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 300
     or p_artist is null or char_length(btrim(p_artist)) not between 1 and 300
     or (p_duration_ms is not null and p_duration_ms <= 0) then
    raise exception 'INVALID_SONG';
  end if;
  -- The room lock above serializes next-position assignment per room.
  select coalesce(max(q.queue_position),0)+1 into v_position
    from public.queue_items q where q.room_id=p_room_id;
  insert into public.songs(title,artist,album,artwork_url,duration_ms)
    values(btrim(p_title),btrim(p_artist),nullif(btrim(p_album),''),p_artwork_url,p_duration_ms)
    returning id into v_song;
  insert into public.queue_items(room_id,song_id,added_by_member_id,queue_position,status)
    values(p_room_id,v_song,v_member,v_position,'PENDING');
  return v_song;
end $$;

create or replace function public.cast_vote(p_queue_item_id uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, auth
as $$
declare v_room_id uuid; v_room_status text; v_member uuid; v_queue_status text;
begin
  -- Global writer lock order is room first, then membership, then queue item.
  -- close_room takes the room lock, and suggest_song uses the same order before
  -- touching queue data, preventing both post-close votes and lock-order cycles.
  select q.room_id into v_room_id
    from public.queue_items q where q.id=p_queue_item_id;
  if not found then raise exception 'ROOM_MEMBERSHIP_REQUIRED'; end if;

  select r.status into v_room_status
    from public.rooms r where r.id=v_room_id for update;
  if not found then raise exception 'ROOM_MEMBERSHIP_REQUIRED'; end if;
  if v_room_status <> 'active' then raise exception 'ROOM_CLOSED'; end if;

  select m.id into v_member from public.room_members m
  where m.room_id=v_room_id and m.user_id=auth.uid() and m.left_at is null
  for update;
  if v_member is null then raise exception 'ROOM_MEMBERSHIP_REQUIRED'; end if;

  select q.status into v_queue_status from public.queue_items q
  where q.id=p_queue_item_id and q.room_id=v_room_id for update;
  if not found or v_queue_status is null
      or v_queue_status not in ('PENDING','QUEUED') then
    raise exception 'ROOM_MEMBERSHIP_REQUIRED';
  end if;

  insert into public.votes(queue_item_id,member_id) values(p_queue_item_id,v_member)
  on conflict (queue_item_id,member_id) where member_id is not null do nothing;
end $$;

revoke all on function public.create_room(text,text),
  public.join_room_by_invite(uuid,text),public.close_room(uuid),public.leave_room(uuid) from public,anon,authenticated;
grant execute on function public.create_room(text,text),
  public.join_room_by_invite(uuid,text),public.close_room(uuid),public.leave_room(uuid) to authenticated;
revoke all on function public.suggest_song(uuid,text,text,text,text,integer),
  public.cast_vote(uuid) from public,anon,authenticated;
grant execute on function public.suggest_song(uuid,text,text,text,text,integer),
  public.cast_vote(uuid) to authenticated;

alter table public.hosts alter column refresh_token drop not null;
commit;
