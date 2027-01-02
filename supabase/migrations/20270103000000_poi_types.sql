-- Place types: every place can have a type (built-in, or one the trip owner created).
--
-- Built-in types (cafe, viewpoint, food, temple, rest, stay, fuel, photo) live in the app; a place just
-- stores the key. Custom types are the owner's own list (poi_types). People in any trip that owner
-- owns can read the list and pick from it for their own places, but only the owner changes it.
-- A place whose type no longer exists is shown as "general", so deleting a type needs no other change.

create table public.poi_types (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  emoji text not null check (char_length(emoji) between 1 and 16),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index poi_types_user_idx on public.poi_types (user_id, position);

grant select, insert, update, delete on public.poi_types to authenticated;
alter table public.poi_types enable row level security;

-- Is the signed-in person in a trip that _owner owns? (security definer: reads trip_members without RLS)
create function private.shares_trip_with_owner(_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.trip_members o
    join public.trip_members me on me.trip_id = o.trip_id
    where o.user_id = _owner and o.role = 'owner' and me.user_id = (select auth.uid())
  );
$$;

create policy "Read own types and the types of trip owners I am with" on public.poi_types for select to authenticated
  using ((select auth.uid()) = user_id or private.shares_trip_with_owner(user_id));
create policy "Add own types" on public.poi_types for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Edit own types" on public.poi_types for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Delete own types" on public.poi_types for delete to authenticated
  using ((select auth.uid()) = user_id);

create trigger poi_types_touch before insert or update on public.poi_types
  for each row execute function private.touch_updated_at();

-- At most 30 custom types per person.
create function private.limit_poi_types() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.poi_types where user_id = new.user_id) >= 30 then
    raise exception 'too_many_types' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger poi_types_limit before insert on public.poi_types
  for each row execute function private.limit_poi_types();

-- A place's type: a built-in key, or the id (32 hex characters) of one of the owner's custom types.
alter table public.pois add column type text check (type is null or char_length(type) between 1 and 40);

-- Public share links: places carry their type, and the custom types they use are included.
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
    'poi_types', coalesce((
      select jsonb_agg(jsonb_build_object('key', replace(t.id::text, '-', ''), 'name', t.name, 'emoji', t.emoji, 'color', t.color) order by t.position, t.created_at)
      from public.poi_types t
      where t.user_id = (select tr.user_id from public.trips tr where tr.id = v_link.trip_id)
        and exists (select 1 from public.pois x where x.trip_id = v_link.trip_id and x.type = replace(t.id::text, '-', ''))), '[]'::jsonb),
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
                                          'created_at', x.created_at, 'by', p.n, 'type', x.type) order by x.created_at, x.id)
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
