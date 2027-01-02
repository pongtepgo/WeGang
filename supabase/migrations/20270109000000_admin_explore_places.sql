-- Phase 8 A: admins with roles, and the "useful places" of the Explore tab.
--
-- Roles: 'super' can do everything, including adding and removing admins (also other supers).
-- 'places' manages useful places and their categories; 'news' (part B), 'market' and 'members' (phase 9)
-- are reserved now so the admin page can assign them. The last super admin cannot be removed.
-- The first super admin is added by hand in the SQL Editor (the email is not kept in this repository):
--   insert into public.admin_roles (user_id, role)
--   select id, 'super' from auth.users where lower(email) = lower('<email>');
--
-- Everyone (signed in or not) reads published places and active categories: they are public information.

-- ─── admins ────────────────────────────────────────────────────────────────────────────────────────
create table public.admin_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('super', 'places', 'news', 'market', 'members')),
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.admin_audit (
  id bigint generated always as identity primary key,
  actor uuid references auth.users (id) on delete set null,
  action text not null check (action in ('grant', 'revoke')),
  target uuid,
  target_email text,
  role text not null,
  at timestamptz not null default now()
);

/** The signed-in person is a super admin, or has this role. */
create function private.has_admin_role(_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.admin_roles r
    where r.user_id = (select auth.uid()) and (r.role = 'super' or r.role = _role)
  );
$$;
grant execute on function private.has_admin_role(text) to anon, authenticated;

alter table public.admin_roles enable row level security;
alter table public.admin_audit enable row level security;
-- People see their own roles; super admins see everyone's. Changes only through the functions below.
create policy "Own roles or super reads all" on public.admin_roles for select to authenticated
  using (user_id = (select auth.uid()) or private.has_admin_role('super'));
create policy "Super reads audit" on public.admin_audit for select to authenticated
  using (private.has_admin_role('super'));
revoke all on public.admin_roles, public.admin_audit from anon, authenticated;
grant select on public.admin_roles, public.admin_audit to authenticated;

create function public.my_admin_roles() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(role order by role), '{}') from public.admin_roles where user_id = (select auth.uid());
$$;

/** Super admins only: every admin with email, name and roles. */
create function public.admin_list() returns table (user_id uuid, email text, display_name text, roles text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_admin_role('super') then raise exception 'not_allowed'; end if;
  return query
    select r.user_id, u.email::text, coalesce(p.display_name, ''), array_agg(r.role order by r.role)
    from public.admin_roles r
    join auth.users u on u.id = r.user_id
    left join public.profiles p on p.id = r.user_id
    group by r.user_id, u.email, p.display_name
    order by u.email;
end $$;

/** Super admins only. The person must have signed in to WeGang at least once (so the account exists). */
create function public.admin_grant(p_email text, p_role text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if not private.has_admin_role('super') then raise exception 'not_allowed'; end if;
  if p_role not in ('super', 'places', 'news', 'market', 'members') then raise exception 'bad_role'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if v_user is null then raise exception 'no_such_user'; end if;
  insert into public.admin_roles (user_id, role, granted_by) values (v_user, p_role, (select auth.uid()))
  on conflict do nothing;
  if found then
    insert into public.admin_audit (actor, action, target, target_email, role) values ((select auth.uid()), 'grant', v_user, lower(trim(p_email)), p_role);
  end if;
  return v_user;
end $$;

/** Super admins only. Refuses to remove the last super admin. */
create function public.admin_revoke(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not private.has_admin_role('super') then raise exception 'not_allowed'; end if;
  -- Serialise changes to the super list so two admins cannot remove each other at the same moment.
  perform 1 from public.admin_roles where role = 'super' for update;
  if p_role = 'super' and (select count(*) from public.admin_roles where role = 'super') <= 1
     and exists (select 1 from public.admin_roles where user_id = p_user and role = 'super') then
    raise exception 'last_super';
  end if;
  delete from public.admin_roles where user_id = p_user and role = p_role;
  if found then
    select email into v_email from auth.users where id = p_user;
    insert into public.admin_audit (actor, action, target, target_email, role) values ((select auth.uid()), 'revoke', p_user, v_email, p_role);
  end if;
end $$;

revoke all on function public.my_admin_roles(), public.admin_list(), public.admin_grant(text, text), public.admin_revoke(uuid, text) from public, anon;
grant execute on function public.my_admin_roles(), public.admin_list(), public.admin_grant(text, text), public.admin_revoke(uuid, text) to authenticated;

-- ─── useful places ─────────────────────────────────────────────────────────────────────────────────
/** At most 5 numbers; each is digits with optional leading +, spaces or dashes, 3 to 20 characters (e.g. 1669, 02-123 4567). */
create function private.valid_phones(_phones text[]) returns boolean
language sql immutable as $$
  select cardinality(_phones) <= 5
    and coalesce((select bool_and(p ~ '^\+?[0-9][0-9 -]{1,18}[0-9]$') from unnest(_phones) p), true)
$$;
grant execute on function private.valid_phones(text[]) to anon, authenticated;

create table public.explore_categories (
  id uuid primary key default gen_random_uuid(),
  key text unique check (key is null or key ~ '^[a-z_]{2,30}$'),
  name_th text not null check (char_length(name_th) between 1 and 60),
  name_en text not null check (char_length(name_en) between 1 and 60),
  -- A Lucide icon name; the app shows a pin when it does not know the name.
  icon text not null default 'map-pin' check (icon ~ '^[a-z0-9-]{1,40}$'),
  color text not null default '#253C59' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position integer not null default 0,
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.explore_places (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.explore_categories (id) on delete restrict,
  name_th text check (name_th is null or char_length(name_th) between 1 and 120),
  name_en text check (name_en is null or char_length(name_en) between 1 and 120),
  -- National numbers have no location: both or neither.
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  phones text[] not null default '{}',
  address text not null default '' check (char_length(address) <= 300),
  hours text not null default '' check (char_length(hours) <= 200),
  url text check (url is null or (url ~ '^https://' and char_length(url) <= 300)),
  note text not null default '' check (char_length(note) <= 500),
  -- When an admin last checked the details against an official source. Shown in the app.
  verified_at date,
  published boolean not null default false,
  source text not null default 'admin' check (source in ('admin', 'osm')),
  osm_id text unique,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint explore_places_has_name check (name_th is not null or name_en is not null),
  constraint explore_places_location_pair check ((lat is null) = (lng is null)),
  constraint explore_places_phones check (private.valid_phones(phones))
);
create index explore_places_category_idx on public.explore_places (category_id);
create trigger explore_categories_touch before insert or update on public.explore_categories for each row execute function private.touch_updated_at();
create trigger explore_places_touch before insert or update on public.explore_places for each row execute function private.touch_updated_at();

alter table public.explore_categories enable row level security;
alter table public.explore_places enable row level security;
create policy "Everyone reads active categories" on public.explore_categories for select to anon, authenticated
  using (is_active or private.has_admin_role('places'));
create policy "Places admins add categories" on public.explore_categories for insert to authenticated
  with check (private.has_admin_role('places'));
create policy "Places admins change categories" on public.explore_categories for update to authenticated
  using (private.has_admin_role('places')) with check (private.has_admin_role('places'));
create policy "Places admins delete categories" on public.explore_categories for delete to authenticated
  using (private.has_admin_role('places'));

create policy "Everyone reads published places" on public.explore_places for select to anon, authenticated
  using (
    (published and exists (select 1 from public.explore_categories c where c.id = category_id and c.is_active))
    or private.has_admin_role('places')
  );
create policy "Places admins add places" on public.explore_places for insert to authenticated
  with check (private.has_admin_role('places'));
create policy "Places admins change places" on public.explore_places for update to authenticated
  using (private.has_admin_role('places')) with check (private.has_admin_role('places'));
create policy "Places admins delete places" on public.explore_places for delete to authenticated
  using (private.has_admin_role('places'));

revoke all on public.explore_categories, public.explore_places from anon, authenticated;
grant select on public.explore_categories, public.explore_places to anon;
grant select, insert, update, delete on public.explore_categories, public.explore_places to authenticated;

-- The 8 starting categories (admins can rename, recolour, reorder or hide them).
insert into public.explore_categories (key, name_th, name_en, icon, color, position) values
  ('emergency', 'เบอร์ฉุกเฉิน', 'Emergency numbers', 'siren', '#d32f2f', 0),
  ('hospital', 'โรงพยาบาล', 'Hospitals', 'hospital', '#c2185b', 1),
  ('police', 'ตำรวจทางหลวง / ตำรวจท่องเที่ยว', 'Highway & tourist police', 'shield', '#1565c0', 2),
  ('garage', 'อู่ซ่อมรถ / ศูนย์บริการ', 'Garages & service centres', 'wrench', '#5d4037', 3),
  ('fuel', 'ปั๊มน้ำมัน / ชาร์จ EV', 'Fuel & EV charging', 'fuel', '#2e7d32', 4),
  ('tyres', 'ร้านยางและอะไหล่', 'Tyres & parts', 'disc', '#455a64', 5),
  ('rest', 'จุดพักรถ', 'Rest stops', 'coffee', '#ef6c00', 6),
  ('other', 'อื่น ๆ', 'Other', 'map-pin', '#253C59', 7)
on conflict (key) do nothing;
