-- Local-only pgTAP coverage for public.pulsecheck_join_current_checkin and the response rules it
-- relies on. Fixtures are rolled back and are not seed data.
--
-- Each refusal test pins the expected error code and is built so that only the rule it names can
-- refuse it: for example the "someone else's assignment" test uses an assignment that is current,
-- delivered and unanswered, so ownership is the only reason left for refusal.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();

INSERT INTO auth.users (id, email)
VALUES
    ('d1111111-1111-4111-8111-111111111111', 'pulse-a@example.test'),
    ('d2222222-2222-4222-8222-222222222222', 'pulse-b@example.test'),
    ('d3333333-3333-4333-8333-333333333333', 'pulse-c@example.test');

INSERT INTO public.areas (id, country_code, country_name, administrative_region, locality, neighborhood_name)
VALUES
    ('dddddddd-0000-4000-8000-000000000001', 'NG', 'Nigeria', 'Lagos', 'Ikeja', 'Pulse Test North'),
    ('dddddddd-0000-4000-8000-000000000002', 'NG', 'Nigeria', 'Lagos', 'Ikeja', 'Pulse Test South'),
    ('dddddddd-0000-4000-8000-000000000003', 'NG', 'Nigeria', 'Lagos', 'Ikeja', 'Pulse Test East'),
    ('dddddddd-0000-4000-8000-000000000004', 'NG', 'Nigeria', 'Lagos', 'Ikeja', 'Pulse Test West');

-- A saved North, East and West; B saved North; C saved nothing. Nobody saved South. No coordinates.
INSERT INTO public.user_locations (owner_id, area_id)
VALUES
    ('d1111111-1111-4111-8111-111111111111', 'dddddddd-0000-4000-8000-000000000001'),
    ('d1111111-1111-4111-8111-111111111111', 'dddddddd-0000-4000-8000-000000000003'),
    ('d1111111-1111-4111-8111-111111111111', 'dddddddd-0000-4000-8000-000000000004'),
    ('d2222222-2222-4222-8222-222222222222', 'dddddddd-0000-4000-8000-000000000001');

INSERT INTO public.pulsecheck_prompts (id, area_id, scheduled_at, expires_at, status)
VALUES
    -- North, this hour: open. The function must reuse it rather than create another.
    ('e0000000-0000-4000-8000-000000000010', 'dddddddd-0000-4000-8000-000000000001',
     date_trunc('hour', now()), date_trunc('hour', now()) + interval '1 hour', 'open'),
    -- North, two hours ago: its window is over.
    ('e0000000-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001',
     date_trunc('hour', now()) - interval '2 hours', date_trunc('hour', now()) - interval '1 hour', 'open'),
    -- East, this hour: cancelled.
    ('e0000000-0000-4000-8000-000000000030', 'dddddddd-0000-4000-8000-000000000003',
     date_trunc('hour', now()), date_trunc('hour', now()) + interval '1 hour', 'cancelled'),
    -- West, this hour: still marked open but already expired.
    ('e0000000-0000-4000-8000-000000000040', 'dddddddd-0000-4000-8000-000000000004',
     date_trunc('hour', now()), date_trunc('hour', now()) + interval '1 microsecond', 'open');

INSERT INTO public.pulsecheck_assignments (id, prompt_id, user_id, delivered_at, status)
VALUES
    -- A's assignment to this hour's North prompt, created by trusted code but never delivered.
    ('e1000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000010',
     'd1111111-1111-4111-8111-111111111111', NULL, 'assigned'),
    -- A's delivered assignment to the expired North prompt.
    ('e1000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001',
     'd1111111-1111-4111-8111-111111111111', date_trunc('hour', now()) - interval '2 hours', 'delivered');

-- Definition and privileges.
SELECT has_function('public', 'pulsecheck_join_current_checkin', ARRAY['uuid'], 'check-in function exists');
SELECT is(
    (SELECT prosecdef FROM pg_proc WHERE oid = 'public.pulsecheck_join_current_checkin(uuid)'::regprocedure),
    true,
    'check-in function runs as its owner'
);
SELECT is(
    (SELECT proconfig FROM pg_proc WHERE oid = 'public.pulsecheck_join_current_checkin(uuid)'::regprocedure),
    ARRAY['search_path=""'],
    'check-in function pins an empty search_path'
);
SELECT is(has_function_privilege('anon', 'public.pulsecheck_join_current_checkin(uuid)', 'EXECUTE'), false, 'anonymous visitors cannot call the check-in function');
SELECT is(has_function_privilege('authenticated', 'public.pulsecheck_join_current_checkin(uuid)', 'EXECUTE'), true, 'signed-in users can call the check-in function');

SET LOCAL ROLE anon;
SELECT throws_ok(
    $$ SELECT * FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001') $$,
    '42501',
    NULL,
    'an anonymous call is refused'
);
RESET ROLE;

-- Person A.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'd1111111-1111-4111-8111-111111111111';

SELECT is(
    (SELECT assignment_id FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001')),
    'e1000000-0000-4000-8000-000000000010'::uuid,
    'joining reuses the existing prompt and the person''s existing assignment'
);
SELECT is(
    (SELECT assignment_status || '/' || (delivered_at IS NOT NULL)::text FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001')),
    'delivered/true',
    'an undelivered assignment is delivered when the person checks in'
);
SELECT ok(
    (SELECT server_time IS NOT NULL FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001')),
    'the check-in carries the database clock'
);
SELECT is(
    (SELECT count(*) FROM public.pulsecheck_assignments
     WHERE prompt_id = 'e0000000-0000-4000-8000-000000000010'),
    1::bigint,
    'joining several times leaves one assignment for the person'
);
SELECT throws_ok(
    $$ SELECT * FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000002') $$,
    '42501',
    NULL,
    'a person cannot join an area they have not saved'
);
SELECT throws_ok(
    $$ SELECT * FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000003') $$,
    '55000',
    NULL,
    'a cancelled prompt for this hour is not reopened'
);
SELECT throws_ok(
    $$ SELECT * FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000004') $$,
    '55000',
    NULL,
    'an expired prompt for this hour is not handed out'
);

SELECT lives_ok(
    $$
        INSERT INTO public.pulsecheck_responses (assignment_id, respondent_id, response_value, observed_at)
        VALUES ('e1000000-0000-4000-8000-000000000010', 'd1111111-1111-4111-8111-111111111111', 'no_electricity', now())
    $$,
    'a person can answer their current check-in'
);
SELECT is(
    (SELECT assignment_status FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001')),
    'responded',
    'the assignment is marked responded, and joining again does not reopen it'
);
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_responses (assignment_id, respondent_id, response_value, observed_at)
        VALUES ('e1000000-0000-4000-8000-000000000010', 'd1111111-1111-4111-8111-111111111111', 'electricity_available', now())
    $$,
    '42501',
    NULL,
    'a second answer to the same check-in is refused'
);
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_responses (assignment_id, respondent_id, response_value, observed_at)
        VALUES ('e1000000-0000-4000-8000-000000000001', 'd1111111-1111-4111-8111-111111111111', 'electricity_available', now())
    $$,
    '42501',
    NULL,
    'an answer observed after the prompt window is refused'
);

-- Person B, same area and hour.
SET LOCAL request.jwt.claim.sub = 'd2222222-2222-4222-8222-222222222222';

SELECT is(
    (SELECT prompt_id FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001')),
    'e0000000-0000-4000-8000-000000000010'::uuid,
    'a second person in the same area and hour joins the same prompt'
);
SELECT is((SELECT count(*) FROM public.pulsecheck_responses), 0::bigint, 'another person cannot read someone else''s answer');
SELECT is((SELECT count(*) FROM public.pulsecheck_assignments WHERE user_id <> 'd2222222-2222-4222-8222-222222222222'), 0::bigint, 'another person cannot see someone else''s assignment');
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_responses (assignment_id, respondent_id, response_value, observed_at)
        VALUES ('e1000000-0000-4000-8000-000000000010', 'd2222222-2222-4222-8222-222222222222', 'electricity_available', now())
    $$,
    '42501',
    NULL,
    'a person cannot answer someone else''s assignment'
);
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_responses (assignment_id, respondent_id, response_value, observed_at)
        VALUES ('e1000000-0000-4000-8000-000000000010', 'd1111111-1111-4111-8111-111111111111', 'electricity_available', now())
    $$,
    '42501',
    NULL,
    'a person cannot answer in someone else''s name'
);

-- Person C has no saved area.
SET LOCAL request.jwt.claim.sub = 'd3333333-3333-4333-8333-333333333333';
SELECT throws_ok(
    $$ SELECT * FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001') $$,
    '42501',
    NULL,
    'a person without that saved area cannot join it'
);

RESET ROLE;
SELECT is(
    (SELECT count(*) FROM public.pulsecheck_prompts
     WHERE area_id = 'dddddddd-0000-4000-8000-000000000001' AND scheduled_at = date_trunc('hour', now())),
    1::bigint,
    'no second prompt was created for the area and hour'
);
SELECT is(
    (SELECT count(*) FROM public.pulsecheck_assignments WHERE prompt_id = 'e0000000-0000-4000-8000-000000000010'),
    2::bigint,
    'both people share that prompt, one assignment each'
);
SELECT is(
    (SELECT count(*) FROM public.pulsecheck_responses WHERE assignment_id = 'e1000000-0000-4000-8000-000000000010'),
    1::bigint,
    'exactly one answer was stored for the check-in'
);
SELECT is(
    (SELECT count(*) FROM public.pulsecheck_prompts WHERE area_id IN ('dddddddd-0000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000004')),
    2::bigint,
    'refused check-ins created no new prompts'
);

SELECT * FROM finish();
ROLLBACK;
