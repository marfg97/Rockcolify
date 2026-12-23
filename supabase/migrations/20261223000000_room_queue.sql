begin;

create table if not exists public.room_queue (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  spotify_track_id text not null,
  spotify_uri text not null,
  track_name text not null,
  artist_names text[] not null default '{}'::text[],
  album_name text,
  image_url text,
  created_at timestamptz not null default now()
);

create index if not exists room_queue_room_created_idx
  on public.room_queue(room_id, created_at);

alter table public.room_queue enable row level security;

revoke all on table public.room_queue from anon, authenticated;

grant select,insert,update,delete on table public.room_queue to authenticated;

create policy "room_queue_owner_and_members_read"
  on public.room_queue for select
  to authenticated
  using (
    exists (
      select 1 from public.room_members rm
      where rm.room_id = room_queue.room_id
        and rm.user_id = auth.uid()
        and rm.left_at is null
    )
  );

create policy "room_queue_owner_and_members_insert"
  on public.room_queue for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.room_members rm
      where rm.room_id = room_queue.room_id
        and rm.user_id = auth.uid()
        and rm.left_at is null
    )
  );

commit;
