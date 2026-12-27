-- WeGang phase 3: group trips.
-- Adds members, invite codes and profiles, and replaces the owner-only policies from the
-- first migration with membership-based ones. Safe to run once on a project that already
-- has data: existing trips get their owner as a member and existing users get a profile.

-- ─── helper functions (private schema: not exposed through the REST API) ───────────────────────
create schema if not exists private;
grant usage on schema private to authenticated;

-- ─── tables ────────────────────────────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  avatar_url text,
  updated_at timestamptz not null default now()
);

create table public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
create index trip_members_user_idx on public.trip_members (user_id);

create table public.trip_invites (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code text not null unique,
  expires_at timestamptz not null,
  max_uses integer not null check (max_uses between 1 and 50),
  uses integer not null default 0,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index trip_invites_trip_idx on public.trip_invites (trip_id);

-- ─── membership helpers (SECURITY DEFINER so policies on trip_members cannot recurse) ───────────
create function private.is_trip_member(_trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = _trip and m.user_id = (select auth.uid())
  );
$$;

create function private.is_trip_owner(_trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = _trip and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;

-- A profile is visible to its owner, to people who share a trip with it, and to current members of
-- a trip it contributed to (so a member who left stays attributed on what they added).
create function private.can_see_profile(_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select
    _uid = (select auth.uid())
    or exists (
      select 1 from public.trip_members a
      join public.trip_members b on b.trip_id = a.trip_id
      where a.user_id = (select auth.uid()) and b.user_id = _uid
    )
    or exists (select 1 from public.pois p where p.user_id = _uid and private.is_trip_member(p.trip_id))
    or exists (select 1 from public.media m where m.user_id = _uid and private.is_trip_member(m.trip_id))
    or exists (select 1 from public.track_points t where t.user_id = _uid and private.is_trip_member(t.trip_id));
$$;

-- Storage object names look like <user_id>/<trip_id>/<file>; tolerate anything else.
create function private.try_uuid(_t text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return _t::uuid;
exception when others then
  return null;
end;
$$;

create function private.can_read_trip_object(_object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_trip_member(private.try_uuid((storage.foldername(_object_name))[2])), false);
$$;

grant execute on function
  private.is_trip_member(uuid), private.is_trip_owner(uuid), private.can_see_profile(uuid),
  private.try_uuid(text), private.can_read_trip_object(text)
  to authenticated;

-- ─── backfill existing data ────────────────────────────────────────────────────────────────────
insert into public.profiles (id, display_name, avatar_url)
select u.id,
       coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), nullif(u.raw_user_meta_data ->> 'name', ''), split_part(coalesce(u.email, ''), '@', 1)),
       coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture')
from auth.users u
on conflict (id) do nothing;

insert into public.trip_members (trip_id, user_id, role)
select t.id, t.user_id, 'owner' from public.trips t
on conflict do nothing;

-- ─── triggers ──────────────────────────────────────────────────────────────────────────────────
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), nullif(new.raw_user_meta_data ->> 'name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.handle_new_trip() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.trip_members (trip_id, user_id, role) values (new.id, new.user_id, 'owner')
  on conflict do nothing;
  return new;
end;
$$;
create trigger on_trip_created after insert on public.trips
  for each row execute function private.handle_new_trip();

-- updated_at is set by the server so other members can pull "changes since" reliably.
create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger trips_touch before insert or update on public.trips for each row execute function private.touch_updated_at();
create trigger pois_touch before insert or update on public.pois for each row execute function private.touch_updated_at();
create trigger media_touch before insert or update on public.media for each row execute function private.touch_updated_at();

-- ─── track points: several members can record the same session number at the same instant ──────
alter table public.track_points add column created_at timestamptz not null default now();
alter table public.track_points drop constraint track_points_pkey;
alter table public.track_points add primary key (trip_id, user_id, session, ts);
create index track_points_trip_created_idx on public.track_points (trip_id, created_at);

-- ─── row level security ────────────────────────────────────────────────────────────────────────
drop policy "Owner can manage own trips" on public.trips;
drop policy "Owner can manage own track points" on public.track_points;
drop policy "Owner can manage own pois" on public.pois;
drop policy "Owner can manage own media" on public.media;

alter table public.profiles enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_invites enable row level security;

-- trips: members read; only the owner (trips.user_id) creates, edits and deletes
create policy "Members read trips" on public.trips for select to authenticated
  using (private.is_trip_member(id));
create policy "Users create own trips" on public.trips for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Owner updates trip" on public.trips for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Owner deletes trip" on public.trips for delete to authenticated
  using ((select auth.uid()) = user_id);

-- content: every member reads everything in the trip; writes only on own rows inside own trips
create policy "Members read track points" on public.track_points for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Members add own track points" on public.track_points for insert to authenticated
  with check ((select auth.uid()) = user_id and private.is_trip_member(trip_id));
create policy "Members update own track points" on public.track_points for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and private.is_trip_member(trip_id));
create policy "Members delete own track points" on public.track_points for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Members read pois" on public.pois for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Members add own pois" on public.pois for insert to authenticated
  with check ((select auth.uid()) = user_id and private.is_trip_member(trip_id));
create policy "Members update own pois" on public.pois for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and private.is_trip_member(trip_id));
create policy "Members delete own pois" on public.pois for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Members read media" on public.media for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Members add own media" on public.media for insert to authenticated
  with check ((select auth.uid()) = user_id and private.is_trip_member(trip_id));
create policy "Members update own media" on public.media for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and private.is_trip_member(trip_id));
create policy "Members delete own media" on public.media for delete to authenticated
  using ((select auth.uid()) = user_id);

-- membership and invites are changed only through the functions below
create policy "Members see members" on public.trip_members for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Owner sees invites" on public.trip_invites for select to authenticated
  using (private.is_trip_owner(trip_id));
create policy "See visible profiles" on public.profiles for select to authenticated
  using (private.can_see_profile(id));
create policy "Update own profile" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

grant select on public.trip_members, public.trip_invites, public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

-- ─── functions the app calls (RPC) ─────────────────────────────────────────────────────────────
create function public.create_trip_invite(p_trip uuid, p_ttl_days integer default 7, p_max_uses integer default 10)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
  v_bytes bytea;
  v_try integer := 0;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not private.is_trip_owner(p_trip) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_ttl_days not between 1 and 30 or p_max_uses not between 1 and 50 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;

  loop
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_code := '';
    for i in 0..9 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
    end loop;
    begin
      insert into public.trip_invites (trip_id, code, expires_at, max_uses)
      values (p_trip, v_code, now() + make_interval(days => p_ttl_days), p_max_uses);
      return v_code;
    exception when unique_violation then
      v_try := v_try + 1;
      if v_try > 5 then raise; end if;
    end;
  end loop;
end;
$$;

create function public.revoke_trip_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.trip_invites i set revoked_at = now()
  where i.id = p_invite and private.is_trip_owner(i.trip_id) and i.revoked_at is null;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
end;
$$;

create function public.join_trip(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.trip_invites%rowtype;
  v_clean text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  -- One generic error for every failure so codes cannot be probed.
  select * into v_inv from public.trip_invites where code = v_clean for update;
  if not found or v_inv.revoked_at is not null or v_inv.expires_at <= now() or v_inv.uses >= v_inv.max_uses then
    raise exception 'invalid_invite' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.trip_members where trip_id = v_inv.trip_id and user_id = v_uid) then
    return v_inv.trip_id; -- already in: do not use up an invite
  end if;
  if (select count(*) from public.trip_members where trip_id = v_inv.trip_id) >= 20 then
    raise exception 'invalid_invite' using errcode = 'P0001';
  end if;
  insert into public.trip_members (trip_id, user_id, role) values (v_inv.trip_id, v_uid, 'member');
  update public.trip_invites set uses = uses + 1 where id = v_inv.id;
  return v_inv.trip_id;
end;
$$;

create function public.leave_trip(p_trip uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if private.is_trip_owner(p_trip) then raise exception 'owner_cannot_leave' using errcode = 'P0001'; end if;
  delete from public.trip_members where trip_id = p_trip and user_id = (select auth.uid());
end;
$$;

create function public.remove_trip_member(p_trip uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_trip_owner(p_trip) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_user = (select auth.uid()) then raise exception 'owner_cannot_leave' using errcode = 'P0001'; end if;
  delete from public.trip_members where trip_id = p_trip and user_id = p_user and role <> 'owner';
end;
$$;

-- Functions are callable by default; only signed-in users may call these.
revoke all on function public.create_trip_invite(uuid, integer, integer) from public, anon;
revoke all on function public.revoke_trip_invite(uuid) from public, anon;
revoke all on function public.join_trip(text) from public, anon;
revoke all on function public.leave_trip(uuid) from public, anon;
revoke all on function public.remove_trip_member(uuid, uuid) from public, anon;
grant execute on function public.create_trip_invite(uuid, integer, integer) to authenticated;
grant execute on function public.revoke_trip_invite(uuid) to authenticated;
grant execute on function public.join_trip(text) to authenticated;
grant execute on function public.leave_trip(uuid) to authenticated;
grant execute on function public.remove_trip_member(uuid, uuid) to authenticated;

-- ─── storage: members read each other's files in shared trips; writes stay in the owner's folder ──
drop policy "Users read own media files" on storage.objects;
drop policy "Users upload to own media folder" on storage.objects;

create policy "Read own or trip members files" on storage.objects for select to authenticated
  using (
    bucket_id = 'media'
    and ((storage.foldername(name))[1] = (select auth.jwt() ->> 'sub') or private.can_read_trip_object(name))
  );
create policy "Upload to own folder in own trips" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub')
    and private.can_read_trip_object(name)
  );
-- "Users update own media files" and "Users delete own media files" from the first migration stay as is.
