-- Friends see each other's uploaded profile picture: anyone who can see a person's profile (same trip, or the
-- person added something to a trip I am in) can read the file in that person's avatars folder. Still private to
-- everyone else; writing stays limited to the owner's own folder.
create policy "Read avatars of people I share a trip with" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and coalesce(private.can_see_profile(private.try_uuid((storage.foldername(name))[1])), false));
