-- Local-only pgTAP coverage for the initial GridReceipt schema.
-- Test fixtures are rolled back and are not seed data.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();

INSERT INTO auth.users (id, email)
VALUES
    ('11111111-1111-4111-8111-111111111111', 'gridreceipt-test-a@example.test'),
    ('22222222-2222-4222-8222-222222222222', 'gridreceipt-test-b@example.test'),
    ('33333333-3333-4333-8333-333333333333', 'gridreceipt-test-c@example.test');

INSERT INTO public.profiles (id, display_name, account_type)
VALUES
    ('11111111-1111-4111-8111-111111111111', 'Test A', 'household'),
    ('22222222-2222-4222-8222-222222222222', 'Test B', 'business');

INSERT INTO public.areas (
    id,
    country_code,
    country_name,
    administrative_region,
    locality,
    neighborhood_name
)
VALUES (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'NG',
    'Nigeria',
    'Lagos',
    'Ikeja',
    'Alausa'
);

INSERT INTO public.user_locations (id, owner_id, area_id, latitude, longitude)
VALUES
    (
        'a1000000-0000-4000-8000-000000000001',
        '11111111-1111-4111-8111-111111111111',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        6.6018,
        3.3515
    ),
    (
        'b1000000-0000-4000-8000-000000000002',
        '22222222-2222-4222-8222-222222222222',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        6.6020,
        3.3517
    );

INSERT INTO public.electricity_events (
    id,
    owner_id,
    area_id,
    started_at,
    restored_at,
    reported_at,
    source_type,
    location_id
)
VALUES
    (
        'a2000000-0000-4000-8000-000000000001',
        '11111111-1111-4111-8111-111111111111',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '2026-01-10 08:00:00+00',
        '2026-01-10 10:00:00+00',
        '2026-01-10 10:15:00+00',
        'historical',
        'a1000000-0000-4000-8000-000000000001'
    ),
    (
        'b2000000-0000-4000-8000-000000000002',
        '22222222-2222-4222-8222-222222222222',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '2026-01-11 08:00:00+00',
        NULL,
        '2026-01-11 08:05:00+00',
        'manual',
        'b1000000-0000-4000-8000-000000000002'
    );

INSERT INTO public.expenses (
    id,
    owner_id,
    electricity_event_id,
    category,
    amount,
    currency_code,
    occurred_at
)
VALUES
    (
        'a3000000-0000-4000-8000-000000000001',
        '11111111-1111-4111-8111-111111111111',
        'a2000000-0000-4000-8000-000000000001',
        'generator_fuel',
        1200.50,
        'NGN',
        '2026-01-10 09:00:00+00'
    ),
    (
        'b3000000-0000-4000-8000-000000000002',
        '22222222-2222-4222-8222-222222222222',
        'b2000000-0000-4000-8000-000000000002',
        'other',
        25.75,
        'USD',
        '2026-01-11 09:00:00+00'
    );

INSERT INTO public.business_impact (
    id,
    owner_id,
    electricity_event_id,
    productive_hours_lost,
    operations_stopped,
    estimated_financial_impact,
    estimated_impact_currency_code
)
VALUES
    (
        'a4000000-0000-4000-8000-000000000001',
        '11111111-1111-4111-8111-111111111111',
        'a2000000-0000-4000-8000-000000000001',
        2.00,
        true,
        5000.00,
        'NGN'
    ),
    (
        'b4000000-0000-4000-8000-000000000002',
        '22222222-2222-4222-8222-222222222222',
        'b2000000-0000-4000-8000-000000000002',
        1.50,
        false,
        NULL,
        NULL
    );

INSERT INTO public.pulsecheck_prompts (id, area_id, scheduled_at, expires_at, status)
VALUES
    (
        'c1000000-0000-4000-8000-000000000001',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '2000-02-01 10:00:00+00',
        '2000-02-01 10:30:00+00',
        'open'
    ),
    (
        'c1000000-0000-4000-8000-000000000002',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '2000-02-01 10:10:00+00',
        '2000-02-01 10:40:00+00',
        'open'
    ),
    (
        'c1000000-0000-4000-8000-000000000003',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '2000-02-01 10:00:00+00',
        '2000-02-01 10:30:00+00',
        'cancelled'
    ),
    (
        'c1000000-0000-4000-8000-000000000004',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '2000-02-01 10:10:00+00',
        '2000-02-01 10:40:00+00',
        'open'
    ),
    (
        'c1000000-0000-4000-8000-000000000005',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        statement_timestamp() - interval '365 days',
        statement_timestamp() + interval '365 days',
        'open'
    ),
    (
        'c1000000-0000-4000-8000-000000000006',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        statement_timestamp() - interval '1 day',
        statement_timestamp() + interval '1 day',
        'open'
    );

INSERT INTO public.pulsecheck_assignments (
    id,
    prompt_id,
    user_id,
    delivered_at,
    responded_at,
    status
)
VALUES
    (
        'c2000000-0000-4000-8000-000000000001',
        'c1000000-0000-4000-8000-000000000001',
        '11111111-1111-4111-8111-111111111111',
        '2000-02-01 10:00:00+00',
        NULL,
        'expired'
    ),
    (
        'c2000000-0000-4000-8000-000000000002',
        'c1000000-0000-4000-8000-000000000001',
        '22222222-2222-4222-8222-222222222222',
        '2000-02-01 10:00:00+00',
        '2000-02-01 10:05:00+00',
        'responded'
    ),
    (
        'c2000000-0000-4000-8000-000000000003',
        'c1000000-0000-4000-8000-000000000002',
        '11111111-1111-4111-8111-111111111111',
        NULL,
        NULL,
        'assigned'
    ),
    (
        'c2000000-0000-4000-8000-000000000004',
        'c1000000-0000-4000-8000-000000000004',
        '11111111-1111-4111-8111-111111111111',
        '2000-02-01 10:10:00+00',
        NULL,
        'delivered'
    ),
    (
        'c2000000-0000-4000-8000-000000000005',
        'c1000000-0000-4000-8000-000000000002',
        '22222222-2222-4222-8222-222222222222',
        '2000-02-01 10:10:00+00',
        NULL,
        'delivered'
    ),
    (
        'c2000000-0000-4000-8000-000000000006',
        'c1000000-0000-4000-8000-000000000003',
        '11111111-1111-4111-8111-111111111111',
        '2000-02-01 10:00:00+00',
        NULL,
        'delivered'
    ),
    (
        'c2000000-0000-4000-8000-000000000007',
        'c1000000-0000-4000-8000-000000000005',
        '11111111-1111-4111-8111-111111111111',
        statement_timestamp() - interval '1 day',
        NULL,
        'delivered'
    ),
    (
        'c2000000-0000-4000-8000-000000000008',
        'c1000000-0000-4000-8000-000000000006',
        '11111111-1111-4111-8111-111111111111',
        statement_timestamp() - interval '1 day',
        NULL,
        'delivered'
    );

INSERT INTO public.pulsecheck_responses (
    id,
    assignment_id,
    respondent_id,
    response_value,
    observed_at,
    submitted_at
)
VALUES (
    'c3000000-0000-4000-8000-000000000002',
    'c2000000-0000-4000-8000-000000000002',
    '22222222-2222-4222-8222-222222222222',
    'no_electricity',
    '2000-02-01 10:02:00+00',
    '2000-02-01 10:05:00+00'
);

SELECT has_table('public', 'profiles', 'profiles table exists');
SELECT has_table('public', 'areas', 'areas table exists');
SELECT has_table('public', 'user_locations', 'user_locations table exists');
SELECT has_table('public', 'electricity_events', 'electricity_events table exists');
SELECT has_table('public', 'expenses', 'expenses table exists');
SELECT has_table('public', 'business_impact', 'business_impact table exists');
SELECT has_table('public', 'pulsecheck_prompts', 'pulsecheck_prompts table exists');
SELECT has_table('public', 'pulsecheck_assignments', 'pulsecheck_assignments table exists');
SELECT has_table('public', 'pulsecheck_responses', 'pulsecheck_responses table exists');

SELECT ok(
    (
        SELECT count(*) = 9
        FROM pg_catalog.pg_class AS relation
        JOIN pg_catalog.pg_namespace AS schema ON schema.oid = relation.relnamespace
        WHERE schema.nspname = 'public'
          AND relation.relname IN (
              'profiles', 'areas', 'user_locations', 'electricity_events',
              'expenses', 'business_impact', 'pulsecheck_prompts',
              'pulsecheck_assignments', 'pulsecheck_responses'
          )
          AND relation.relrowsecurity
    ),
    'RLS is enabled on all nine GridReceipt tables'
);

SELECT ok(has_table_privilege('anon', 'public.areas', 'SELECT'), 'anon can read areas');
SELECT ok(NOT has_table_privilege('anon', 'public.areas', 'INSERT'), 'anon cannot write areas');
SELECT ok(NOT has_table_privilege('anon', 'public.profiles', 'SELECT'), 'anon cannot read profiles');
SELECT ok(NOT has_table_privilege('anon', 'public.user_locations', 'SELECT'), 'anon cannot read locations');
SELECT ok(NOT has_table_privilege('anon', 'public.electricity_events', 'SELECT'), 'anon cannot read raw events');
SELECT ok(NOT has_table_privilege('anon', 'public.expenses', 'SELECT'), 'anon cannot read expenses');
SELECT ok(NOT has_table_privilege('anon', 'public.business_impact', 'SELECT'), 'anon cannot read business impact');

SET LOCAL ROLE anon;
SELECT is(
    (SELECT count(*) FROM public.areas),
    1::bigint,
    'anonymous users can read shared area reference data'
);
RESET ROLE;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';

SELECT is((SELECT count(*) FROM public.profiles), 1::bigint, 'user reads only their own profile');
SELECT is((SELECT count(*) FROM public.user_locations), 1::bigint, 'user reads only their own locations');
SELECT is((SELECT count(*) FROM public.electricity_events), 1::bigint, 'user reads only their own events');
SELECT is(
    (SELECT count(*) FROM public.electricity_events
     WHERE id = 'b2000000-0000-4000-8000-000000000002'),
    0::bigint,
    'user cannot read another owner outage record'
);
SELECT is((SELECT count(*) FROM public.expenses), 1::bigint, 'user reads only their own expenses');
SELECT is((SELECT count(*) FROM public.business_impact), 1::bigint, 'user reads only their own business impact');
SELECT is((SELECT count(*) FROM public.pulsecheck_prompts), 6::bigint, 'user reads only prompts assigned to them');
SELECT is((SELECT count(*) FROM public.pulsecheck_assignments), 6::bigint, 'user reads only their own assignments');
SELECT is((SELECT count(*) FROM public.pulsecheck_responses), 0::bigint, 'user cannot read another respondent response');
SELECT ok(
    NOT has_column_privilege(
        'authenticated',
        'public.profiles',
        'account_type',
        'UPDATE'
    ),
    'authenticated users cannot change account type'
);
SELECT ok(
    NOT has_column_privilege(
        'authenticated',
        'public.profiles',
        'account_type',
        'INSERT'
    ),
    'authenticated users cannot assign a privileged account type at profile creation'
);
SET LOCAL request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';
SELECT lives_ok(
    $$
        INSERT INTO public.profiles (id, display_name)
        VALUES ('33333333-3333-4333-8333-333333333333', 'Test C')
    $$,
    'client can create its own profile without supplying account type'
);
SELECT is(
    (SELECT account_type FROM public.profiles
     WHERE id = '33333333-3333-4333-8333-333333333333'),
    'household',
    'client-created profile defaults to household'
);
SET LOCAL request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
SELECT ok(
    has_column_privilege('service_role', 'public.profiles', 'id', 'SELECT'),
    'trusted server can identify the profile for account-type administration'
);
SELECT ok(
    has_column_privilege('service_role', 'public.profiles', 'account_type', 'UPDATE'),
    'trusted server can assign an account type'
);
SELECT ok(
    NOT has_column_privilege('service_role', 'public.profiles', 'display_name', 'SELECT'),
    'trusted server profile lookup does not expose display names'
);
SELECT ok(
    NOT has_column_privilege('service_role', 'public.profiles', 'display_name', 'UPDATE'),
    'trusted server account administration cannot alter profile details'
);
SELECT ok(
    NOT has_column_privilege(
        'authenticated',
        'public.electricity_events',
        'reported_at',
        'INSERT'
    ),
    'clients cannot supply or backdate server-recorded report time'
);
SELECT ok(
    NOT has_column_privilege(
        'authenticated',
        'public.pulsecheck_responses',
        'submitted_at',
        'INSERT'
    ),
    'clients cannot override server-recorded submission time'
);
SELECT throws_ok(
    $$
        INSERT INTO public.business_impact (
            owner_id,
            electricity_event_id,
            productive_hours_lost,
            operations_stopped
        )
        VALUES (
            '11111111-1111-4111-8111-111111111111',
            'a2000000-0000-4000-8000-000000000001',
            1.00,
            false
        )
    $$,
    '42501',
    NULL,
    'household user cannot insert business impact'
);
SELECT is_empty(
    $$
        UPDATE public.business_impact
        SET notes = 'household update attempt'
        WHERE id = 'a4000000-0000-4000-8000-000000000001'
        RETURNING id
    $$,
    'household user cannot update business impact'
);

SET LOCAL request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
SELECT lives_ok(
    $$
        INSERT INTO public.business_impact (
            owner_id,
            electricity_event_id,
            productive_hours_lost,
            operations_stopped
        )
        VALUES (
            '22222222-2222-4222-8222-222222222222',
            'b2000000-0000-4000-8000-000000000002',
            1.00,
            false
        )
    $$,
    'business user can insert own business impact'
);
SELECT lives_ok(
    $$
        UPDATE public.business_impact
        SET notes = 'business update allowed'
        WHERE id = 'b4000000-0000-4000-8000-000000000002'
    $$,
    'business user can update own business impact'
);
SET LOCAL request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';

SELECT lives_ok(
    $$
        INSERT INTO public.user_locations (owner_id, area_id, location_label)
        VALUES (
            '11111111-1111-4111-8111-111111111111',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            'Own location'
        )
    $$,
    'user can create their own location'
);
SELECT throws_ok(
    $$
        INSERT INTO public.user_locations (owner_id, area_id, location_label)
        VALUES (
            '22222222-2222-4222-8222-222222222222',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            'Other user location'
        )
    $$,
    '42501',
    NULL,
    'user cannot create a location for another owner'
);
SELECT throws_ok(
    $$
        INSERT INTO public.electricity_events (
            owner_id,
            area_id,
            started_at,
            restored_at
        )
        VALUES (
            '11111111-1111-4111-8111-111111111111',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            now() - interval '2 hours',
            now() - interval '3 hours'
        )
    $$,
    '23514',
    NULL,
    'outage interval cannot restore before it starts'
);
SELECT lives_ok(
    $$
        INSERT INTO public.electricity_events (
            owner_id,
            area_id,
            started_at,
            description
        )
        VALUES (
            '11111111-1111-4111-8111-111111111111',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            now() - interval '2 hours',
            'Lifecycle test outage'
        )
    $$,
    'owner can open an outage record'
);
SELECT lives_ok(
    $$
        UPDATE public.electricity_events
        SET restored_at = now() + interval '1 hour'
        WHERE description = 'Lifecycle test outage'
          AND owner_id = '11111111-1111-4111-8111-111111111111'
    $$,
    'owner can record restoration after the report was submitted'
);
SELECT is(
    (
        SELECT count(*)
        FROM public.electricity_events
        WHERE description = 'Lifecycle test outage'
          AND restored_at > reported_at
    ),
    1::bigint,
    'restoration time may be later than report-submission time'
);
SELECT throws_ok(
    $$
        INSERT INTO public.electricity_events (
            owner_id,
            area_id,
            started_at,
            source_type
        )
        VALUES (
            '11111111-1111-4111-8111-111111111111',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            now() - interval '1 hour',
            'bulk_import'
        )
    $$,
    '23514',
    NULL,
    'users cannot label reports as trusted bulk imports'
);
SELECT is_empty(
    $$
        UPDATE public.user_locations
        SET location_label = 'unauthorized change'
        WHERE owner_id = '22222222-2222-4222-8222-222222222222'
        RETURNING id
    $$,
    'user cannot update another owner location'
);
SELECT is_empty(
    $$
        UPDATE public.pulsecheck_assignments
        SET status = 'responded', responded_at = now()
        WHERE user_id = '22222222-2222-4222-8222-222222222222'
        RETURNING id
    $$,
    'user cannot change another user assignment status'
);
SELECT throws_ok(
    $$
        UPDATE public.pulsecheck_assignments
        SET status = 'responded', responded_at = now()
        WHERE id = 'c2000000-0000-4000-8000-000000000001'
    $$,
    '42501',
    NULL,
    'user cannot mark an assignment responded without its own response'
);

SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_prompts (area_id, scheduled_at, expires_at)
        VALUES (
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            now(),
            now() + interval '30 minutes'
        )
    $$,
    '42501',
    NULL,
    'authenticated users cannot create prompts'
);
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_assignments (prompt_id, user_id)
        VALUES (
            'c1000000-0000-4000-8000-000000000002',
            '11111111-1111-4111-8111-111111111111'
        )
    $$,
    '42501',
    NULL,
    'authenticated users cannot assign prompts to themselves'
);

SELECT lives_ok(
    $$
        INSERT INTO public.pulsecheck_responses (
            assignment_id,
            respondent_id,
            response_value,
            observed_at
        )
        VALUES (
            'c2000000-0000-4000-8000-000000000008',
            '11111111-1111-4111-8111-111111111111',
            'electricity_available',
            now()
        )
    $$,
    'user can submit an observation within an active prompt window'
);
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_responses (
            assignment_id,
            respondent_id,
            response_value,
            observed_at
        )
        VALUES (
            'c2000000-0000-4000-8000-000000000007',
            '11111111-1111-4111-8111-111111111111',
            'electricity_available',
            statement_timestamp() + interval '1 minute'
        )
    $$,
    '42501',
    NULL,
    'user cannot submit a future observation inside the prompt window'
);

SELECT lives_ok(
    $$
        INSERT INTO public.pulsecheck_responses (
            assignment_id,
            respondent_id,
            response_value,
            observed_at
        )
        VALUES (
            'c2000000-0000-4000-8000-000000000001',
            '11111111-1111-4111-8111-111111111111',
            'electricity_available',
            '2000-02-01 10:20:00+00'
        )
    $$,
    'user can submit an offline response for their own assignment'
);
SELECT ok(
    (
        SELECT now() > expires_at
        FROM public.pulsecheck_prompts
        WHERE id = 'c1000000-0000-4000-8000-000000000001'
    ),
    'offline response fixture synchronizes after prompt expiry'
);
SELECT ok(
    (
        SELECT observed_at < submitted_at
        FROM public.pulsecheck_responses
        WHERE assignment_id = 'c2000000-0000-4000-8000-000000000001'
    ),
    'offline observation time is preserved separately from server submission time'
);
SELECT is(
    (
        SELECT status
        FROM public.pulsecheck_assignments
        WHERE id = 'c2000000-0000-4000-8000-000000000001'
    ),
    'responded',
    'submitting a response updates the matching assignment status'
);
SELECT is(
    (
        SELECT responded_at
        FROM public.pulsecheck_assignments
        WHERE id = 'c2000000-0000-4000-8000-000000000001'
    ),
    (
        SELECT submitted_at
        FROM public.pulsecheck_responses
        WHERE assignment_id = 'c2000000-0000-4000-8000-000000000001'
    ),
    'assignment response time matches the server submission time'
);
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_responses (
            assignment_id,
            respondent_id,
            response_value,
            observed_at
        )
        VALUES (
            'c2000000-0000-4000-8000-000000000005',
            '11111111-1111-4111-8111-111111111111',
            'unsure',
            '2000-02-01 10:20:00+00'
        )
    $$,
    '42501',
    NULL,
    'user cannot respond to another user assignment'
);
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_responses (
            assignment_id,
            respondent_id,
            response_value,
            observed_at
        )
        VALUES (
            'c2000000-0000-4000-8000-000000000003',
            '11111111-1111-4111-8111-111111111111',
            'unsure',
            '2000-02-01 10:20:00+00'
        )
    $$,
    '42501',
    NULL,
    'user cannot respond to an undelivered assignment'
);
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_responses (
            assignment_id,
            respondent_id,
            response_value,
            observed_at
        )
        VALUES (
            'c2000000-0000-4000-8000-000000000004',
            '11111111-1111-4111-8111-111111111111',
            'unsure',
            '2000-02-01 10:09:00+00'
        )
    $$,
    '42501',
    NULL,
    'user cannot submit an observation outside the prompt window'
);
SELECT throws_ok(
    $$
        INSERT INTO public.pulsecheck_responses (
            assignment_id,
            respondent_id,
            response_value,
            observed_at
        )
        VALUES (
            'c2000000-0000-4000-8000-000000000006',
            '11111111-1111-4111-8111-111111111111',
            'unsure',
            '2000-02-01 10:20:00+00'
        )
    $$,
    '42501',
    NULL,
    'user cannot respond to a cancelled prompt'
);

SELECT * FROM finish();
ROLLBACK;
