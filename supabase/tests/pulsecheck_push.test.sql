-- Local-only pgTAP coverage for PulseCheck push subscriptions and the hourly target list.
-- Fixtures are rolled back and are not seed data.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();

INSERT INTO auth.users (id, email)
VALUES
    ('f1111111-1111-4111-8111-111111111111', 'push-a@example.test'),
    ('f2222222-2222-4222-8222-222222222222', 'push-b@example.test'),
    ('f3333333-3333-4333-8333-333333333333', 'push-c@example.test');

INSERT INTO public.areas (id, country_code, country_name, administrative_region, locality, neighborhood_name)
VALUES ('ffffffff-0000-4000-8000-000000000001', 'NG', 'Nigeria', 'Lagos', 'Ikeja', 'Push Test Area');

-- A and B saved the area; C saved nothing.
INSERT INTO public.user_locations (owner_id, area_id)
VALUES
    ('f1111111-1111-4111-8111-111111111111', 'ffffffff-0000-4000-8000-000000000001'),
    ('f2222222-2222-4222-8222-222222222222', 'ffffffff-0000-4000-8000-000000000001');

-- This hour's prompt; B has already answered it.
INSERT INTO public.pulsecheck_prompts (id, area_id, scheduled_at, expires_at, status)
VALUES ('f0000000-0000-4000-8000-000000000001', 'ffffffff-0000-4000-8000-000000000001',
        date_trunc('hour', now()), date_trunc('hour', now()) + interval '1 hour', 'open');
INSERT INTO public.pulsecheck_assignments (prompt_id, user_id, delivered_at, responded_at, status)
VALUES ('f0000000-0000-4000-8000-000000000001', 'f2222222-2222-4222-8222-222222222222',
        date_trunc('hour', now()), date_trunc('hour', now()) + interval '1 second', 'responded');

-- Definitions and privileges.
SELECT is((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.push_subscriptions'::regclass), true, 'push subscriptions have row level security');
SELECT is((SELECT prosecdef FROM pg_proc WHERE oid = 'public.pulsecheck_push_subscribe(text,text,text)'::regprocedure), true, 'subscribe runs as its owner');
SELECT is((SELECT proconfig FROM pg_proc WHERE oid = 'public.pulsecheck_push_subscribe(text,text,text)'::regprocedure), ARRAY['search_path=""'], 'subscribe pins an empty search_path');
SELECT is((SELECT proconfig FROM pg_proc WHERE oid = 'public.pulsecheck_push_targets(timestamptz)'::regprocedure), ARRAY['search_path=""'], 'targets pins an empty search_path');
SELECT is(has_function_privilege('anon', 'public.pulsecheck_push_subscribe(text,text,text)', 'EXECUTE'), false, 'anonymous visitors cannot subscribe');
SELECT is(has_function_privilege('authenticated', 'public.pulsecheck_push_subscribe(text,text,text)', 'EXECUTE'), true, 'signed-in users can subscribe');
SELECT is(has_function_privilege('anon', 'public.pulsecheck_push_targets(timestamptz)', 'EXECUTE'), false, 'anonymous visitors cannot list targets');
SELECT is(has_function_privilege('authenticated', 'public.pulsecheck_push_targets(timestamptz)', 'EXECUTE'), false, 'signed-in users cannot list targets');
SELECT is(has_function_privilege('service_role', 'public.pulsecheck_push_targets(timestamptz)', 'EXECUTE'), true, 'the server can list targets');
SELECT is(has_table_privilege('authenticated', 'public.push_subscriptions', 'INSERT'), false, 'signed-in users cannot insert subscriptions directly');
SELECT is(has_table_privilege('authenticated', 'public.push_subscriptions', 'UPDATE'), false, 'signed-in users cannot edit subscriptions');
SELECT is(has_column_privilege('authenticated', 'public.push_subscriptions', 'p256dh', 'SELECT'), false, 'signed-in users cannot read encryption keys back');
SELECT is(has_table_privilege('anon', 'public.push_subscriptions', 'SELECT'), false, 'anonymous visitors cannot read subscriptions');


-- Endpoint allowlist: only real browser push services, so the sender can't be aimed elsewhere.
SELECT is(public.pulsecheck_push_endpoint_allowed('https://fcm.googleapis.com/fcm/send/abc:APA91b'), true, 'Chrome (FCM) endpoints are accepted');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://fcm.googleapis.com/wp/abc'), true, 'Chrome web-push (FCM /wp) endpoints are accepted');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://updates.push.services.mozilla.com/wpush/v2/gAAAA'), true, 'Firefox endpoints are accepted');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://web.push.apple.com/QGcV'), true, 'Safari (Apple) endpoints are accepted');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://wns2-par02p.notify.windows.com/w/?token=abc'), true, 'legacy Edge (WNS) endpoints are accepted');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://FCM.googleapis.com:443/fcm/send/abc'), true, 'host case and an explicit default port are accepted');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://attacker.example/collect'), false, 'an arbitrary HTTPS host is refused');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://fcm.googleapis.com.attacker.example/fcm/send/x'), false, 'a look-alike host ending in another domain is refused');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://fcm.googleapis.com@attacker.example/fcm/send/x'), false, 'user-info that hides the real host is refused');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://fcm.googleapis.com:8443/fcm/send/x'), false, 'a non-default port is refused');
SELECT is(public.pulsecheck_push_endpoint_allowed('http://fcm.googleapis.com/fcm/send/x'), false, 'plain http is refused');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://attacker.example/?next=https://fcm.googleapis.com/'), false, 'a push host only in the query string is refused');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://notify.windows.com.attacker.example/w/'), false, 'a look-alike WNS host is refused');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://fcm.googleapis.com'), false, 'an endpoint without a path is refused');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://127.0.0.1/fcm/send/x'), false, 'an IP address is refused');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://fcm.googleapis.com/fcm/send/x#frag'), false, 'a fragment is refused');
SELECT is(public.pulsecheck_push_endpoint_allowed('https://fcm.googleapis.com/' || repeat('a', 1024)), false, 'an over-long endpoint is refused');

SET LOCAL ROLE anon;
SELECT throws_ok(
    $$ SELECT public.pulsecheck_push_subscribe('https://fcm.googleapis.com/fcm/send/anon', repeat('A', 87), repeat('b', 22)) $$,
    '42501', NULL, 'an anonymous subscribe is refused'
);
RESET ROLE;

-- Person A subscribes two browsers.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f1111111-1111-4111-8111-111111111111';
SELECT lives_ok($$ SELECT public.pulsecheck_push_subscribe('https://fcm.googleapis.com/fcm/send/a-phone', repeat('A', 87), repeat('b', 22)) $$, 'A subscribes a phone');
SELECT lives_ok($$ SELECT public.pulsecheck_push_subscribe('https://fcm.googleapis.com/fcm/send/shared', repeat('C', 87), repeat('d', 22)) $$, 'A subscribes a shared laptop');
SELECT is(
    public.pulsecheck_push_subscribe('https://fcm.googleapis.com/fcm/send/a-phone', repeat('E', 87), repeat('f', 22)),
    (SELECT id FROM public.push_subscriptions WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/a-phone'),
    'subscribing the same browser again updates its row'
);
SELECT is((SELECT count(*) FROM public.push_subscriptions), 2::bigint, 'A sees two subscriptions');
SELECT throws_ok(
    $$ SELECT public.pulsecheck_push_subscribe('http://fcm.googleapis.com/fcm/send/plain', repeat('A', 87), repeat('b', 22)) $$,
    '23514', NULL, 'a non-https endpoint is refused'
);
SELECT throws_ok(
    $$ SELECT public.pulsecheck_push_subscribe('https://attacker.example/collect', repeat('A', 87), repeat('b', 22)) $$,
    '23514', NULL, 'subscribing a non-push-service endpoint is refused'
);
SELECT is((SELECT count(*) FROM public.push_subscriptions WHERE endpoint LIKE '%attacker%'), 0::bigint, 'the refused endpoint was not saved');
SELECT throws_ok(
    $$ SELECT public.pulsecheck_push_subscribe('https://fcm.googleapis.com/fcm/send/bad-key', 'not a key', repeat('b', 22)) $$,
    '23514', NULL, 'a malformed key is refused'
);
SELECT throws_ok(
    $$ INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
       VALUES ('f1111111-1111-4111-8111-111111111111', 'https://fcm.googleapis.com/fcm/send/direct', repeat('A', 87), repeat('b', 22)) $$,
    '42501', NULL, 'a direct insert is refused'
);
RESET ROLE;

-- Person B: cannot see or remove A's subscriptions; takes over the shared laptop by subscribing on it.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f2222222-2222-4222-8222-222222222222';
SELECT is((SELECT count(*) FROM public.push_subscriptions), 0::bigint, 'B cannot see A''s subscriptions');
DELETE FROM public.push_subscriptions WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/a-phone';
SELECT lives_ok($$ SELECT public.pulsecheck_push_subscribe('https://fcm.googleapis.com/fcm/send/shared', repeat('G', 87), repeat('h', 22)) $$, 'B subscribes on the shared laptop');
SELECT is((SELECT count(*) FROM public.push_subscriptions), 1::bigint, 'the shared laptop now belongs to B');
RESET ROLE;

SELECT is((SELECT count(*) FROM public.push_subscriptions WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/a-phone'), 1::bigint, 'B''s delete did not remove A''s phone');
SELECT is(
    (SELECT user_id FROM public.push_subscriptions WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/shared'),
    'f2222222-2222-4222-8222-222222222222'::uuid,
    'the shared laptop moved to B'
);

-- Person C (no saved area) subscribes; A removes their own phone, then resubscribes it.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f3333333-3333-4333-8333-333333333333';
SELECT lives_ok($$ SELECT public.pulsecheck_push_subscribe('https://fcm.googleapis.com/fcm/send/c-phone', repeat('I', 87), repeat('j', 22)) $$, 'C subscribes');
RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f1111111-1111-4111-8111-111111111111';
DELETE FROM public.push_subscriptions WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/a-phone';
SELECT is((SELECT count(*) FROM public.push_subscriptions), 0::bigint, 'A can remove their own subscription');
SELECT lives_ok($$ SELECT public.pulsecheck_push_subscribe('https://fcm.googleapis.com/fcm/send/a-phone', repeat('A', 87), repeat('b', 22)) $$, 'A resubscribes the phone');
SELECT throws_ok($$ SELECT * FROM public.pulsecheck_push_targets() $$, '42501', NULL, 'a signed-in user cannot list targets');
RESET ROLE;

-- The hourly target list, as the server.
SET LOCAL ROLE service_role;
SELECT is(
    (SELECT array_agg(endpoint ORDER BY endpoint) FROM public.pulsecheck_push_targets()),
    ARRAY['https://fcm.googleapis.com/fcm/send/a-phone'],
    'only A is notified: B already answered this hour and C has no saved area'
);
SELECT is(
    (SELECT array_agg(endpoint ORDER BY endpoint) FROM public.pulsecheck_push_targets(now() + interval '1 hour')),
    ARRAY['https://fcm.googleapis.com/fcm/send/a-phone', 'https://fcm.googleapis.com/fcm/send/shared'],
    'next hour B is notified again'
);
SELECT lives_ok(
    $$ UPDATE public.push_subscriptions SET last_sent_at = now(), failure_count = 1 WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/a-phone' $$,
    'the server can record a send'
);
SELECT throws_ok(
    $$ UPDATE public.push_subscriptions SET endpoint = 'https://fcm.googleapis.com/fcm/send/moved' WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/a-phone' $$,
    '42501', NULL, 'the server cannot rewrite an endpoint'
);
SELECT lives_ok($$ DELETE FROM public.push_subscriptions WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/c-phone' $$, 'the server can remove a dropped subscription');
RESET ROLE;

-- Ten-browser limit.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f3333333-3333-4333-8333-333333333333';
SELECT lives_ok(
    $$ SELECT public.pulsecheck_push_subscribe('https://fcm.googleapis.com/fcm/send/c-' || n, repeat('K', 87), repeat('l', 22)) FROM generate_series(1, 12) AS n $$,
    'C subscribes twelve browsers'
);
SELECT is((SELECT count(*) FROM public.push_subscriptions), 10::bigint, 'only the ten most recent browsers are kept');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
