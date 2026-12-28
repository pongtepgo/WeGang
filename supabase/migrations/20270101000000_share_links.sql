-- Phase 5: public, read-only web links to a trip.
-- One link per trip. Creating a new link replaces the old one (the old URL stops working).
-- Nobody reads this table directly except the owner; the public web page goes through the
-- "shared-trip" Edge Function, which calls get_shared_trip() with the service role and signs
-- short-lived URLs for photos and videos. Live locations are never part of a public link.
create table public.trip_share_links (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  show_routes boolean not null default true,
  trim_route_ends boolean not null default true,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

grant select on public.trip_share_links to authenticated;
revoke insert, update, delete on public.trip_share_links from anon, authenticated;
revoke all on public.trip_share_links from anon;
alter table public.trip_share_links enable row level security;
create policy "Owner reads share link" on public.trip_share_links for select to authenticated
  using (private.is_trip_owner(trip_id));

create function public.create_share_link(p_trip uuid, p_show_routes boolean default true, p_trim_route_ends boolean default true)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not private.is_trip_owner(p_trip) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.trip_share_links (trip_id, token, show_routes, trim_route_ends, created_by)
  values (p_trip, v_token, coalesce(p_show_routes, true), coalesce(p_trim_route_ends, true), (select auth.uid()))
  on conflict (trip_id) do update
    set token = excluded.token, show_routes = excluded.show_routes, trim_route_ends = excluded.trim_route_ends,
        created_by = excluded.created_by, created_at = now();
  return v_token;
end;
$$;

create function public.revoke_share_link(p_trip uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_trip_owner(p_trip) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.trip_share_links where trip_id = p_trip;
end;
$$;

-- Everything a public viewer may see, or null for an unknown token. People are referred to by
-- a number (1 = owner) instead of their account id. Only the Edge Function (service role) may call it.
create function public.get_shared_trip(p_token text) returns jsonb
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

revoke all on function public.create_share_link(uuid, boolean, boolean) from public, anon;
revoke all on function public.revoke_share_link(uuid) from public, anon;
revoke all on function public.get_shared_trip(text) from public, anon, authenticated;
grant execute on function public.create_share_link(uuid, boolean, boolean) to authenticated;
grant execute on function public.revoke_share_link(uuid) to authenticated;
grant execute on function public.get_shared_trip(text) to service_role;
