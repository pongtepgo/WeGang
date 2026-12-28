create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('sub', nullif(current_setting('request.jwt.claim.sub', true), '')) $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid() primary key, bucket_id text, name text, owner_id text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
grant usage on schema auth, storage, public to anon, authenticated, service_role;
grant execute on function auth.uid(), auth.jwt(), storage.foldername(text) to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
-- Older Supabase projects grant anon broad table privileges by default; mimic that so RLS is what is being tested.
alter default privileges in schema public grant all on tables to anon;
alter default privileges in schema public grant execute on functions to anon, authenticated;
