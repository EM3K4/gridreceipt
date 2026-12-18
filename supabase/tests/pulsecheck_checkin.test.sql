-- Local-only pgTAP coverage for public.pulsecheck_join_current_checkin and the response rules it
-- relies on. Fixtures are rolled back and are not seed data.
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
    ('dddddddd-0000-4000-8000-000000000002', 'NG', 'Nigeria', 'Lagos', 'Ikeja', 'Pulse Test South');

-- A and B saved the north area; C saved nothing. No coordinates are needed.
INSERT INTO public.user_locations (owner_id, area_id)
VALUES
    ('d1111111-1111-4111-8111-111111111111', 'dddddddd-0000-4000-8000-000000000001'),
    ('d2222222-2222-4222-8222-222222222222', 'dddddddd-0000-4000-8000-000000000001');

-- An expired prompt (last hour's window, already over) with a delivered assignment for A.
INSERT INTO public.pulsecheck_prompts (id, area_id, scheduled_at, expires_at, status)
VALUES (
    'e0000000-0000-4000-8000-000000000001',
    'dddddddd-0000-4000-8000-000000000001',
    date_trunc('hour', now()) - interval '2 hours',
    date_trunc('hour', now()) - interval '1 hour',
    'open'
);
INSERT INTO public.pulsecheck_assignments (id, prompt_id, user_id, delivered_at, status)
VALUES (
    'e1000000-0000-4000-8000-000000000001',
    'e0000000-0000-4000-8000-000000000001',
    'd1111111-1111-4111-8111-111111111111',
    date_trunc('hour', now()) - interval '2 hours',
    'delivered'
);

SELECT has_function('public', 'pulsecheck_join_current_checkin', ARRAY['uuid'], 'check-in function exists');
SELECT is(
    has_function_privilege('anon', 'public.pulsecheck_join_current_checkin(uuid)', 'EXECUTE'),
    false,
    'anonymous visitors cannot call the check-in function'
);
SELECT is(
    has_function_privilege('authenticated', 'public.pulsecheck_join_current_checkin(uuid)', 'EXECUTE'),
    true,
    'signed-in users can call the check-in function'
);

-- Person A.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'd1111111-1111-4111-8111-111111111111';

SELECT is(
    (SELECT count(*) FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001')),
    1::bigint,
    'joining a saved area returns exactly one assignment'
);
SELECT is(
    (SELECT assignment_status FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001')),
    'delivered',
    'the joined assignment is delivered and can be answered'
);
SELECT is(
    (SELECT count(*) FROM public.pulsecheck_assignments
     WHERE user_id = 'd1111111-1111-4111-8111-111111111111'
       AND prompt_id IN (SELECT id FROM public.pulsecheck_prompts WHERE scheduled_at = date_trunc('hour', now()))),
    1::bigint,
    'joining twice in the same hour reuses the same assignment'
);
SELECT throws_ok(
    $$ SELECT * FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000002') $$,
    '42501',
    NULL,
    'a person cannot join an area they have not saved'
);

SELECT lives_ok(
    $$
        INSERT INTO public.pulsecheck_responses (assignment_id, respondent_id, response_value, observed_at)
        SELECT assignment_id, 'd1111111-1111-4111-8111-111111111111', 'no_electricity', now()
        FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001')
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
        SELECT assignment_id, 'd1111111-1111-4111-8111-111111111111', 'electricity_available', now()
        FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001')
    $$,
    NULL,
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
    'an answer observed after the prompt expired is refused'
);

-- Person B, same area and hour.
SET LOCAL request.jwt.claim.sub = 'd2222222-2222-4222-8222-222222222222';

SELECT lives_ok(
    $$ SELECT * FROM public.pulsecheck_join_current_checkin('dddddddd-0000-4000-8000-000000000001') $$,
    'a second person with the same saved area can join'
);
SELECT is((SELECT count(*) FROM public.pulsecheck_responses), 0::bigint, 'another person cannot read someone else''s answer');
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_responses (assignment_id, respondent_id, response_value, observed_at)
        VALUES ('e1000000-0000-4000-8000-000000000001', 'd2222222-2222-4222-8222-222222222222', 'electricity_available', now())
    $$,
    NULL,
    NULL,
    'a person cannot answer someone else''s assignment'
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
    'only one prompt exists for the area and hour'
);
SELECT is(
    (SELECT count(*) FROM public.pulsecheck_assignments AS assignment
     JOIN public.pulsecheck_prompts AS prompt ON prompt.id = assignment.prompt_id
     WHERE prompt.area_id = 'dddddddd-0000-4000-8000-000000000001' AND prompt.scheduled_at = date_trunc('hour', now())),
    2::bigint,
    'both people share that one prompt, one assignment each'
);

SELECT * FROM finish();
ROLLBACK;
