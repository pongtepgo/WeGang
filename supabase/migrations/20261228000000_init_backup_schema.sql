-- WeGang phase 2: per-user backup of trips, routes, places and media metadata.
-- Every row belongs to one user (user_id) and is protected by Row Level Security.
-- Run this once in the Supabase SQL editor (or with `supabase db push`).

create table public.trips (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  note text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create table public.track_points (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session integer not null,
  ts timestamptz not null,
  lat double precision not null,
  lng double precision not null,
  alt double precision,
  accuracy double precision,
  speed double precision,
  primary key (trip_id, session, ts)
);

create table public.pois (
  id uuid primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  note text not null default '',
  lat double precision not null,
  lng double precision not null,
  created_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create table public.media (
  id uuid primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('photo', 'video')),
  -- Object path inside the private "media" bucket: <user_id>/<trip_id>/<media_id>.<ext>
  storage_path text,
  lat double precision,
  lng double precision,
  taken_at timestamptz not null,
  caption text not null default '',
  duration_ms integer,
  size_bytes bigint,
  updated_at timestamptz not null default now()
);

create index trips_user_idx on public.trips (user_id);
create index pois_trip_idx on public.pois (trip_id);
create index media_trip_idx on public.media (trip_id);
create index track_points_user_idx on public.track_points (user_id);

-- Roles need explicit table privileges; RLS below then narrows them to the owner's rows.
grant select, insert, update, delete on public.trips, public.track_points, public.pois, public.media
  to authenticated;

alter table public.trips enable row level security;
alter table public.track_points enable row level security;
alter table public.pois enable row level security;
alter table public.media enable row level security;

create policy "Owner can manage own trips" on public.trips
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Child rows must belong to the caller AND point at a trip the caller owns.
create policy "Owner can manage own track points" on public.track_points
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid()))
  );

create policy "Owner can manage own pois" on public.pois
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid()))
  );

create policy "Owner can manage own media" on public.media
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid()))
  );

-- Private bucket for photos and videos, 50 MB per file (free plan limit).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 52428800, array['image/*', 'video/*'])
on conflict (id) do nothing;

create policy "Users read own media files" on storage.objects
  for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));

create policy "Users upload to own media folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));

create policy "Users update own media files" on storage.objects
  for update to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'))
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));

create policy "Users delete own media files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));
