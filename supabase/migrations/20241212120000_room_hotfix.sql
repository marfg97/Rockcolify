begin;

create extension if not exists pgcrypto;

alter table public.rooms
  add column if not exists owner_user_id uuid references auth.users(id) on delete restrict,
  add column if not exists invite_token uuid not null default gen_random_uuid(),
  add column if not exists status text not null default 'active',
  add column if not exists closed_at timestamptz;

create table if not exists public.room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  role text not null default 'MEMBER' check (role in ('OWNER','MEMBER')),
  joined_at timestamptz not null default now(),
  left_at timestamptz
);

create unique index if not exists room_members_one_active_user
  on public.room_members(room_id,user_id) ;

create table if not exists public.guests (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid,
  nickname varchar(50),
  joined_at timestamptz default now()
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
  user_id uuid unique,
  spotify_user_id varchar(255) unique not null,
  access_token text not null,
  refresh_token text,
  token_expires_at timestamptz not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.hosts
  add column if not exists user_id uuid,
  add column if not exists updated_at timestamptz default now();

create or replace function public.join_room_by_invite(p_invite_token uuid,p_display_name text)
returns table(room_id uuid,room_name text,room_status text,member_role text)
language plpgsql security definer
set search_path = pg_catalog, auth
as $$
#variable_conflict use_column
declare
  v_user uuid;
  v_room public.rooms%rowtype;
  v_role text;
begin
  select r.* into v_room
  from public.rooms r
  where r.invite_token=p_invite_token
  for update;

  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if v_room.status <> 'active' then raise exception 'ROOM_CLOSED'; end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 40 then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;

  v_user := auth.uid();
  if v_user is null then raise exception 'AUTH_REQUIRED'; end if;

   -- Verificar si el miembro ya está activo en la sala
  select rm.role into v_role
  from public.room_members rm
  where rm.room_id = v_room.id and rm.user_id = v_user and rm.left_at is null;

  if found then
    -- Si ya está activo, solo actualizamos su nombre
    update public.room_members
    set display_name = btrim(p_display_name)
    where room_id = v_room.id and user_id = v_user and left_at is null;
  else
    -- Si no está activo, lo insertamos
    insert into public.room_members(room_id, user_id, display_name, role)
    values (v_room.id, v_user, btrim(p_display_name),
      case when v_room.owner_user_id = v_user then 'OWNER' else 'MEMBER' end)
    returning role into v_role;
  end if;

  insert into public.guests(room_id,user_id,nickname,joined_at)
  values(v_room.id,v_user,btrim(p_display_name),now())
  on conflict (room_id,user_id)
  do update set nickname=excluded.nickname,joined_at=now();

  room_id := v_room.id;
  room_name := v_room.name;
  room_status := v_room.status;
  member_role := v_role;
  return next;
end;
$$;

revoke all on function public.join_room_by_invite(uuid,text) from public,anon,authenticated;
grant execute on function public.join_room_by_invite(uuid,text) to authenticated;

commit;
