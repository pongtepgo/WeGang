-- Emergency button: push tokens, alerts to a trip's members, and "acknowledged" marks.
-- Alerts are created only by the Edge Function send-emergency (service role), which also sends the push
-- notifications; people read alerts of trips they belong to and acknowledge them through functions.

-- ─── push tokens (which phones to notify). Nobody reads this table directly; functions do. ──────────
create table public.push_tokens (
  token text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null default 'android',
  updated_at timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from anon, authenticated;

-- A phone registers its token for the signed-in person. A token that was registered by someone else
-- on the same phone moves to the new person. At most 10 tokens per person (the oldest are dropped).
create function public.register_push_token(p_token text, p_platform text default 'android') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  if p_token is null or char_length(p_token) not between 20 and 200 or p_token !~ '^Expo(nent)?PushToken\[.+\]$' then
    raise exception 'invalid_token';
  end if;
  insert into public.push_tokens (token, user_id, platform) values (p_token, (select auth.uid()), coalesce(p_platform, 'android'))
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
  delete from public.push_tokens where user_id = (select auth.uid()) and token in (
    select token from public.push_tokens where user_id = (select auth.uid()) order by updated_at desc offset 10);
end $$;

create function public.unregister_push_token(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_tokens where token = p_token and user_id = (select auth.uid());
$$;

-- ─── alerts ────────────────────────────────────────────────────────────────────────────────────────
create table public.emergency_alerts (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('breakdown', 'accident', 'lost', 'sick', 'other')),
  message text not null default '' check (char_length(message) <= 200),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  -- Who got a push request (they have a registered phone) and who has no phone that can receive one.
  sent_to uuid[] not null default '{}',
  no_device uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index emergency_alerts_trip_idx on public.emergency_alerts (trip_id, created_at desc);

create table public.emergency_acks (
  alert_id uuid not null references public.emergency_alerts (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  acked_at timestamptz not null default now(),
  primary key (alert_id, user_id)
);

create function private.can_see_alert(_alert uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.emergency_alerts a where a.id = _alert and private.is_trip_member(a.trip_id));
$$;
grant execute on function private.can_see_alert(uuid) to authenticated;

alter table public.emergency_alerts enable row level security;
alter table public.emergency_acks enable row level security;
create policy "Members read alerts" on public.emergency_alerts for select to authenticated
  using (private.is_trip_member(trip_id));
create policy "Members read acks" on public.emergency_acks for select to authenticated
  using (private.can_see_alert(alert_id));
-- Writes only through the Edge Function (service role) and the functions below.
revoke insert, update, delete on public.emergency_alerts, public.emergency_acks from anon, authenticated;
grant select on public.emergency_alerts, public.emergency_acks to authenticated;

-- A member of the trip (not the sender) says "I saw it". Asking twice is harmless.
create function public.ack_emergency(p_alert uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  if not private.can_see_alert(p_alert) then raise exception 'not_found'; end if;
  if exists (select 1 from public.emergency_alerts where id = p_alert and sender_id = (select auth.uid())) then return; end if;
  insert into public.emergency_acks (alert_id, user_id) values (p_alert, (select auth.uid())) on conflict do nothing;
end $$;

-- The sender ends the alert ("I am safe").
create function public.close_emergency(p_alert uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.emergency_alerts set closed_at = now()
  where id = p_alert and sender_id = (select auth.uid()) and closed_at is null;
  if not found then raise exception 'not_found'; end if;
end $$;

revoke all on function public.register_push_token(text, text), public.unregister_push_token(text),
  public.ack_emergency(uuid), public.close_emergency(uuid) from public, anon;
grant execute on function public.register_push_token(text, text), public.unregister_push_token(text),
  public.ack_emergency(uuid), public.close_emergency(uuid) to authenticated;
