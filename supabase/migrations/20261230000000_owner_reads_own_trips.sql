-- Fix: the app uploads trips with INSERT .. ON CONFLICT DO UPDATE (upsert). For that statement
-- Postgres also checks the SELECT policy against the new row, but the owner's trip_members row is
-- only created by an AFTER INSERT trigger, so is_trip_member(id) is still false at that moment and
-- every brand-new trip was rejected with "violates row-level security policy".
-- Letting the owner always read their own trips (by trips.user_id) removes the chicken-and-egg problem.
drop policy "Members read trips" on public.trips;
create policy "Members and owner read trips" on public.trips for select to authenticated
  using ((select auth.uid()) = user_id or private.is_trip_member(id));
