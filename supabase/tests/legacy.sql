insert into auth.users (id, email, raw_user_meta_data) values
 ('aaaaaaaa-0000-0000-0000-00000000000a', 'a@example.com', '{"full_name":"Alice","avatar_url":"https://x/a.png"}'),
 ('bbbbbbbb-0000-0000-0000-00000000000b', 'bob@example.com', '{}');
insert into public.trips (id, user_id, name, created_at) values ('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-00000000000a','Legacy trip', now());
insert into public.track_points (trip_id, user_id, session, ts, lat, lng) values ('11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-00000000000a',1,now(),1,1);
insert into public.pois (id, trip_id, user_id, title, lat, lng, created_at) values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','aaaaaaaa-0000-0000-0000-00000000000a','Legacy poi',1,1,now());
