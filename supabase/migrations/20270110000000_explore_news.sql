-- Phase 8 B: news and place ideas in the Explore tab. Written by admins with the 'news' role (or super admins).
-- Everyone (signed in or not) reads published articles that have not expired. Cover pictures live in the
-- public bucket "explore-media" (the content is public anyway); only news admins can upload or delete there.

create table public.explore_articles (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('news', 'idea')),
  title_th text not null check (char_length(title_th) between 1 and 150),
  title_en text check (title_en is null or char_length(title_en) between 1 and 150),
  -- Simple Markdown: # headings, **bold**, - lists, [text](https://…) links. Rendered without HTML.
  body_th text not null check (char_length(body_th) between 1 and 10000),
  body_en text check (body_en is null or char_length(body_en) between 1 and 10000),
  cover_path text check (cover_path is null or cover_path ~ '^articles/[0-9a-f-]{36}-[0-9]{10,14}\.(jpg|png|webp)$'),
  -- The original source of a news item.
  source_url text check (source_url is null or (source_url ~ '^https://\S+$' and char_length(source_url) <= 300)),
  -- Place ideas may point at a place: both or neither.
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  pinned boolean not null default false,
  published boolean not null default false,
  published_at timestamptz,
  -- After this moment the article disappears from the app by itself (for example a road closure during a festival).
  expires_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint explore_articles_location_pair check ((lat is null) = (lng is null))
);
create index explore_articles_list_idx on public.explore_articles (pinned desc, published_at desc);

-- The first time an article is published it gets its date; unpublishing keeps it.
create function private.stamp_published_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.published and new.published_at is null then new.published_at = now(); end if;
  new.updated_at = now();
  return new;
end $$;
create trigger explore_articles_stamp before insert or update on public.explore_articles
  for each row execute function private.stamp_published_at();

alter table public.explore_articles enable row level security;
create policy "Everyone reads live articles" on public.explore_articles for select to anon, authenticated
  using ((published and (expires_at is null or expires_at > now())) or private.has_admin_role('news'));
create policy "News admins add articles" on public.explore_articles for insert to authenticated
  with check (private.has_admin_role('news'));
create policy "News admins change articles" on public.explore_articles for update to authenticated
  using (private.has_admin_role('news')) with check (private.has_admin_role('news'));
create policy "News admins delete articles" on public.explore_articles for delete to authenticated
  using (private.has_admin_role('news'));
revoke all on public.explore_articles from anon, authenticated;
grant select on public.explore_articles to anon;
grant select, insert, update, delete on public.explore_articles to authenticated;

-- Cover pictures: public to read, 2 MB, pictures only; news admins write under articles/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('explore-media', 'explore-media', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy "News admins upload covers" on storage.objects for insert to authenticated
  with check (bucket_id = 'explore-media' and (storage.foldername(name))[1] = 'articles' and private.has_admin_role('news'));
create policy "News admins replace covers" on storage.objects for update to authenticated
  using (bucket_id = 'explore-media' and private.has_admin_role('news'))
  with check (bucket_id = 'explore-media' and (storage.foldername(name))[1] = 'articles' and private.has_admin_role('news'));
create policy "News admins delete covers" on storage.objects for delete to authenticated
  using (bucket_id = 'explore-media' and private.has_admin_role('news'));
create policy "News admins list covers" on storage.objects for select to authenticated
  using (bucket_id = 'explore-media' and private.has_admin_role('news'));
