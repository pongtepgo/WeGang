-- Phase 4: live location sharing.
-- One row per person per trip holding only the latest position (overwritten about every 30 s),
-- so the table never grows with time. Turning sharing off deletes the row; leaving or being removed
-- from the trip deletes it too. Freshness is judged by updated_at, which the server sets.
create table public.live_locations (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy real check (accuracy is null or accuracy >= 0),
  heading real,
  speed real,
  updated_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
create index live_locations_user_idx on public.live_locations (user_id);

grant select, insert, update, delete on public.live_locations to authenticated;
alter table public.live_locations enable row level security;

create policy "Members read live locations" on public.live_locations for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Members share own location" on public.live_locations for insert to authenticated
  with check ((select auth.uid()) = user_id and private.is_trip_member(trip_id));
create policy "Members update own location" on public.live_locations for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and private.is_trip_member(trip_id));
create policy "Users delete own location" on public.live_locations for delete to authenticated
  using ((select auth.uid()) = user_id);

create trigger live_locations_touch before insert or update on public.live_locations
  for each row execute function private.touch_updated_at();

-- Someone who leaves or is removed stops being visible right away.
create function private.drop_live_location() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.live_locations where trip_id = old.trip_id and user_id = old.user_id;
  return old;
end;
$$;
create trigger on_trip_member_removed after delete on public.trip_members
  for each row execute function private.drop_live_location();
