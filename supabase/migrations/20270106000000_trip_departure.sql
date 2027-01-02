-- Departure time of a trip and when to remind people before it. Only the trip owner can change them
-- (existing "Owner updates trip" policy); members read them with the rest of the trip and each phone
-- schedules its own local reminders from these two fields.

create function private.valid_reminder_offsets(offsets integer[]) returns boolean
language sql immutable as $$
  select cardinality(offsets) <= 8
    and coalesce((select bool_and(v between 1 and 20160) from unnest(offsets) v), true)
$$;
grant execute on function private.valid_reminder_offsets(integer[]) to authenticated;

alter table public.trips add column depart_at timestamptz;
-- Minutes before departure, for example {1440,60,10}. At most 8 values, each 1 minute to 14 days.
alter table public.trips add column remind_offsets integer[] not null default '{}';
alter table public.trips add constraint trips_remind_offsets_valid check (private.valid_reminder_offsets(remind_offsets));
