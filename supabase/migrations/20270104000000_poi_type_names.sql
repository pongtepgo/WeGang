-- Custom place types get a Thai and an English name, so each person sees the name in the language of
-- their own screen. `name` stays (it is the fallback and what older app versions read); the app
-- writes name = the Thai name if there is one, otherwise the English one.

alter table public.poi_types
  add column name_th text check (name_th is null or char_length(name_th) between 1 and 40),
  add column name_en text check (name_en is null or char_length(name_en) between 1 and 40);

-- Types made before this: a name with Thai letters becomes the Thai name, anything else the English name.
-- (tests/sync/... and supabase/tests/poitypes.mjs run this exact statement.)
update public.poi_types
   set name_th = case when name ~ '[\u0e00-\u0e7f]' then name end,
       name_en = case when name !~ '[\u0e00-\u0e7f]' then name end
 where name_th is null and name_en is null;

-- Public share links send both names.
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
      select jsonb_agg(jsonb_build_object('key', replace(t.id::text, '-', ''), 'name', t.name, 'name_th', t.name_th, 'name_en', t.name_en, 'emoji', t.emoji, 'color', t.color) order by t.position, t.created_at)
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
