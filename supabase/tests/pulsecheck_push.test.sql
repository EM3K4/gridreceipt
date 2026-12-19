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

SET LOCAL ROLE anon;
SELECT throws_ok(
    $$ SELECT public.pulsecheck_push_subscribe('https://push.example.test/anon', repeat('A', 87), repeat('b', 22)) $$,
    '42501', NULL, 'an anonymous subscribe is refused'
);
RESET ROLE;

-- Person A subscribes two browsers.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f1111111-1111-4111-8111-111111111111';
SELECT lives_ok($$ SELECT public.pulsecheck_push_subscribe('https://push.example.test/a-phone', repeat('A', 87), repeat('b', 22)) $$, 'A subscribes a phone');
SELECT lives_ok($$ SELECT public.pulsecheck_push_subscribe('https://push.example.test/shared', repeat('C', 87), repeat('d', 22)) $$, 'A subscribes a shared laptop');
SELECT is(
    public.pulsecheck_push_subscribe('https://push.example.test/a-phone', repeat('E', 87), repeat('f', 22)),
    (SELECT id FROM public.push_subscriptions WHERE endpoint = 'https://push.example.test/a-phone'),
    'subscribing the same browser again updates its row'
);
SELECT is((SELECT count(*) FROM public.push_subscriptions), 2::bigint, 'A sees two subscriptions');
SELECT throws_ok(
    $$ SELECT public.pulsecheck_push_subscribe('http://push.example.test/plain', repeat('A', 87), repeat('b', 22)) $$,
    '23514', NULL, 'a non-https endpoint is refused'
);
SELECT throws_ok(
    $$ SELECT public.pulsecheck_push_subscribe('https://push.example.test/bad-key', 'not a key', repeat('b', 22)) $$,
    '23514', NULL, 'a malformed key is refused'
);
SELECT throws_ok(
    $$ INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
       VALUES ('f1111111-1111-4111-8111-111111111111', 'https://push.example.test/direct', repeat('A', 87), repeat('b', 22)) $$,
    '42501', NULL, 'a direct insert is refused'
);
RESET ROLE;

-- Person B: cannot see or remove A's subscriptions; takes over the shared laptop by subscribing on it.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f2222222-2222-4222-8222-222222222222';
SELECT is((SELECT count(*) FROM public.push_subscriptions), 0::bigint, 'B cannot see A''s subscriptions');
DELETE FROM public.push_subscriptions WHERE endpoint = 'https://push.example.test/a-phone';
SELECT lives_ok($$ SELECT public.pulsecheck_push_subscribe('https://push.example.test/shared', repeat('G', 87), repeat('h', 22)) $$, 'B subscribes on the shared laptop');
SELECT is((SELECT count(*) FROM public.push_subscriptions), 1::bigint, 'the shared laptop now belongs to B');
RESET ROLE;

SELECT is((SELECT count(*) FROM public.push_subscriptions WHERE endpoint = 'https://push.example.test/a-phone'), 1::bigint, 'B''s delete did not remove A''s phone');
SELECT is(
    (SELECT user_id FROM public.push_subscriptions WHERE endpoint = 'https://push.example.test/shared'),
    'f2222222-2222-4222-8222-222222222222'::uuid,
    'the shared laptop moved to B'
);

-- Person C (no saved area) subscribes; A removes their own phone, then resubscribes it.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f3333333-3333-4333-8333-333333333333';
SELECT lives_ok($$ SELECT public.pulsecheck_push_subscribe('https://push.example.test/c-phone', repeat('I', 87), repeat('j', 22)) $$, 'C subscribes');
RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f1111111-1111-4111-8111-111111111111';
DELETE FROM public.push_subscriptions WHERE endpoint = 'https://push.example.test/a-phone';
SELECT is((SELECT count(*) FROM public.push_subscriptions), 0::bigint, 'A can remove their own subscription');
SELECT lives_ok($$ SELECT public.pulsecheck_push_subscribe('https://push.example.test/a-phone', repeat('A', 87), repeat('b', 22)) $$, 'A resubscribes the phone');
SELECT throws_ok($$ SELECT * FROM public.pulsecheck_push_targets() $$, '42501', NULL, 'a signed-in user cannot list targets');
RESET ROLE;

-- The hourly target list, as the server.
SET LOCAL ROLE service_role;
SELECT is(
    (SELECT array_agg(endpoint ORDER BY endpoint) FROM public.pulsecheck_push_targets()),
    ARRAY['https://push.example.test/a-phone'],
    'only A is notified: B already answered this hour and C has no saved area'
);
SELECT is(
    (SELECT array_agg(endpoint ORDER BY endpoint) FROM public.pulsecheck_push_targets(now() + interval '1 hour')),
    ARRAY['https://push.example.test/a-phone', 'https://push.example.test/shared'],
    'next hour B is notified again'
);
SELECT lives_ok(
    $$ UPDATE public.push_subscriptions SET last_sent_at = now(), failure_count = 1 WHERE endpoint = 'https://push.example.test/a-phone' $$,
    'the server can record a send'
);
SELECT throws_ok(
    $$ UPDATE public.push_subscriptions SET endpoint = 'https://push.example.test/moved' WHERE endpoint = 'https://push.example.test/a-phone' $$,
    '42501', NULL, 'the server cannot rewrite an endpoint'
);
SELECT lives_ok($$ DELETE FROM public.push_subscriptions WHERE endpoint = 'https://push.example.test/c-phone' $$, 'the server can remove a dropped subscription');
RESET ROLE;

-- Ten-browser limit.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f3333333-3333-4333-8333-333333333333';
SELECT lives_ok(
    $$ SELECT public.pulsecheck_push_subscribe('https://push.example.test/c-' || n, repeat('K', 87), repeat('l', 22)) FROM generate_series(1, 12) AS n $$,
    'C subscribes twelve browsers'
);
SELECT is((SELECT count(*) FROM public.push_subscriptions), 10::bigint, 'only the ten most recent browsers are kept');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
