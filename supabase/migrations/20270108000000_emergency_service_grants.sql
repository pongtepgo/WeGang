-- Fix: the send-emergency Edge Function runs as the service role, which this project never granted
-- table access (every earlier grant names `authenticated` only). Without these grants the function
-- failed with HTTP 500 before saving or sending anything. Only what the function needs.
grant select on public.trip_members, public.trips, public.profiles to service_role;
grant select, delete on public.push_tokens to service_role;
grant select, insert on public.emergency_alerts to service_role;
