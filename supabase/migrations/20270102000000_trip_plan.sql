-- Phase 6: trip plan (stops planned before the trip) and place search quota.
--
-- plan_stops: ordered stops of a trip (start, meeting point, sights, rest, fuel, destination, other).
--   Only the trip owner creates, edits, reorders and deletes stops; every member reads them.
--   Members (and the owner) can tick a stop as reached through set_plan_stop_done(); that only
--   touches done_at / done_by.
-- places_usage: how many place searches each person ran per day, so the Google Places quota
--   (5,000 free Text Search Pro requests per month) cannot be used up by one person.

create table public.plan_stops (
  id uuid primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('start', 'meetup', 'poi', 'rest', 'fuel', 'destination', 'other')),
  title text not null check (char_length(title) between 1 and 120),
  note text not null default '' check (char_length(note) <= 1000),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  position integer not null check (position >= 0),
  planned_at timestamptz,
  done_at timestamptz,
  done_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index plan_stops_trip_idx on public.plan_stops (trip_id, position);

grant select, insert, update, delete on public.plan_stops to authenticated;
alter table public.plan_stops enable row level security;

create policy "Members read plan" on public.plan_stops for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owner adds plan stops" on public.plan_stops for insert to authenticated
  with check ((select auth.uid()) = user_id and private.is_trip_owner(trip_id));
create policy "Owner edits plan stops" on public.plan_stops for update to authenticated
  using (private.is_trip_owner(trip_id))
  with check ((select auth.uid()) = user_id and private.is_trip_owner(trip_id));
create policy "Owner deletes plan stops" on public.plan_stops for delete to authenticated
  using (private.is_trip_owner(trip_id));

create trigger plan_stops_touch before insert or update on public.plan_stops
  for each row execute function private.touch_updated_at();

-- A plan holds at most 100 stops (the app allows 60).
create function private.limit_plan_stops() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.plan_stops where trip_id = new.trip_id) >= 100 then
    raise exception 'too_many_stops' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger plan_stops_limit before insert on public.plan_stops
  for each row execute function private.limit_plan_stops();

-- Any member ticks (or unticks) a stop. Only done_at / done_by change, and the server sets the time.
create function public.set_plan_stop_done(p_stop uuid, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_trip uuid;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select trip_id into v_trip from public.plan_stops where id = p_stop;
  if v_trip is null or not private.is_trip_member(v_trip) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.plan_stops
     set done_at = case when p_done then now() else null end,
         done_by = case when p_done then (select auth.uid()) else null end
   where id = p_stop;
end;
$$;
revoke all on function public.set_plan_stop_done(uuid, boolean) from public, anon;
grant execute on function public.set_plan_stop_done(uuid, boolean) to authenticated;

-- ─── place search quota ───────────────────────────────────────────────────────────────────────
create table public.places_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  count integer not null default 0,
  primary key (user_id, day)
);
alter table public.places_usage enable row level security;
revoke all on public.places_usage from anon, authenticated;

-- Counts one search and returns true, or returns false (without counting) when the person's daily
-- cap or the whole project's monthly cap is reached. Only the Edge Function (service role) calls it.
create function public.bump_places_usage(p_user uuid, p_day_cap integer, p_month_cap integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_month integer;
  v_count integer;
begin
  select coalesce(sum(count), 0) into v_month from public.places_usage where day >= date_trunc('month', v_today)::date;
  if v_month >= p_month_cap then return false; end if;
  insert into public.places_usage (user_id, day, count) values (p_user, v_today, 1)
  on conflict (user_id, day) do update set count = public.places_usage.count + 1
    where public.places_usage.count < p_day_cap
  returning count into v_count;
  return v_count is not null;
end;
$$;
revoke all on function public.bump_places_usage(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.bump_places_usage(uuid, integer, integer) to service_role;

-- ─── public share links can include the plan (the owner chooses) ─────────────────────────────
alter table public.trip_share_links add column show_plan boolean not null default false;

drop function public.create_share_link(uuid, boolean, boolean);
create function public.create_share_link(
  p_trip uuid, p_show_routes boolean default true, p_trim_route_ends boolean default true, p_show_plan boolean default false
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not private.is_trip_owner(p_trip) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.trip_share_links (trip_id, token, show_routes, trim_route_ends, show_plan, created_by)
  values (p_trip, v_token, coalesce(p_show_routes, true), coalesce(p_trim_route_ends, true), coalesce(p_show_plan, false), (select auth.uid()))
  on conflict (trip_id) do update
    set token = excluded.token, show_routes = excluded.show_routes, trim_route_ends = excluded.trim_route_ends,
        show_plan = excluded.show_plan, created_by = excluded.created_by, created_at = now();
  return v_token;
end;
$$;
revoke all on function public.create_share_link(uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.create_share_link(uuid, boolean, boolean, boolean) to authenticated;

-- Same function as before, with the plan added when the owner allowed it.
create or replace function public.get_shared_trip(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_link public.trip_share_links;
  v_result jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into v_link from public.trip_share_links where token = p_token;
  if not found then return null; end if;

  with people as (
    -- Members first (owner, then by join date), then former members whose content is still there.
    select u.user_id, row_number() over (order by u.ord, u.joined_at, u.user_id) as n
    from (
      select m.user_id, case when m.role = 'owner' then 0 else 1 end as ord, m.joined_at
      from public.trip_members m where m.trip_id = v_link.trip_id
      union all
      select x.user_id, 2, null::timestamptz from (
        select user_id from public.pois where trip_id = v_link.trip_id
        union select user_id from public.media where trip_id = v_link.trip_id
        union select user_id from public.track_points where trip_id = v_link.trip_id
      ) x
      where not exists (select 1 from public.trip_members m where m.trip_id = v_link.trip_id and m.user_id = x.user_id)
    ) u
  )
  select jsonb_build_object(
    'trip', (select jsonb_build_object('name', t.name, 'note', t.note, 'created_at', t.created_at)
             from public.trips t where t.id = v_link.trip_id),
    'show_routes', v_link.show_routes,
    'trim_route_ends', v_link.trim_route_ends,
    'show_plan', v_link.show_plan,
    'plan', case when v_link.show_plan then coalesce((
      select jsonb_agg(jsonb_build_object('kind', s.kind, 'title', s.title, 'note', s.note, 'lat', s.lat, 'lng', s.lng,
                                          'position', s.position, 'planned_at', s.planned_at, 'done_at', s.done_at) order by s.position, s.created_at)
      from public.plan_stops s where s.trip_id = v_link.trip_id), '[]'::jsonb)
      else '[]'::jsonb end,
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'n', p.n,
        'name', coalesce(nullif(pr.display_name, ''), null),
        'avatar_url', pr.avatar_url,
        'member', exists (select 1 from public.trip_members m where m.trip_id = v_link.trip_id and m.user_id = p.user_id)
      ) order by p.n)
      from people p left join public.profiles pr on pr.id = p.user_id), '[]'::jsonb),
    'pois', coalesce((
      select jsonb_agg(jsonb_build_object('title', x.title, 'note', x.note, 'lat', x.lat, 'lng', x.lng,
                                          'created_at', x.created_at, 'by', p.n) order by x.created_at, x.id)
      from public.pois x join people p on p.user_id = x.user_id where x.trip_id = v_link.trip_id), '[]'::jsonb),
    'media', coalesce((
      select jsonb_agg(jsonb_build_object('kind', x.kind, 'caption', x.caption, 'lat', x.lat, 'lng', x.lng,
                                          'taken_at', x.taken_at, 'duration_ms', x.duration_ms,
                                          'path', x.storage_path, 'by', p.n) order by x.taken_at, x.id)
      from public.media x join people p on p.user_id = x.user_id
      where x.trip_id = v_link.trip_id and x.storage_path is not null), '[]'::jsonb),
    'points', case when v_link.show_routes then coalesce((
      select jsonb_agg(jsonb_build_array(p.n, x.session, (extract(epoch from x.ts) * 1000)::bigint, x.lat, x.lng)
                       order by p.n, x.session, x.ts)
      from public.track_points x join people p on p.user_id = x.user_id where x.trip_id = v_link.trip_id), '[]'::jsonb)
      else '[]'::jsonb end
  ) into v_result;
  return v_result;
end;
$$;
