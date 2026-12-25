-- Local-only pgTAP coverage for adding, changing and deleting expenses under row-level security.
-- Fixtures are rolled back and are not seed data.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();

INSERT INTO auth.users (id, email)
VALUES
    ('f1111111-1111-4111-8111-111111111111', 'expense-a@example.test'),
    ('f2222222-2222-4222-8222-222222222222', 'expense-b@example.test');

INSERT INTO public.areas (id, country_code, country_name, administrative_region, locality, neighborhood_name)
VALUES ('ffffffff-0000-4000-8000-000000000001', 'NG', 'Nigeria', 'Lagos', 'Ikeja', 'Expense Test');

INSERT INTO public.electricity_events (id, owner_id, area_id, started_at, reported_at)
VALUES
    ('f3000000-0000-4000-8000-000000000001', 'f1111111-1111-4111-8111-111111111111', 'ffffffff-0000-4000-8000-000000000001', '2026-01-10 08:00+00', '2026-01-10 09:00+00'),
    ('f3000000-0000-4000-8000-000000000002', 'f2222222-2222-4222-8222-222222222222', 'ffffffff-0000-4000-8000-000000000001', '2026-01-10 08:00+00', '2026-01-10 09:00+00');

INSERT INTO public.expenses (id, owner_id, category, amount, currency_code, occurred_at)
VALUES ('f4000000-0000-4000-8000-000000000002', 'f2222222-2222-4222-8222-222222222222', 'maintenance', 900, 'NGN', '2026-01-10 10:00+00');

SET LOCAL ROLE anon;
SELECT throws_ok(
    $$ INSERT INTO public.expenses (owner_id, category, amount, currency_code, occurred_at)
       VALUES ('f1111111-1111-4111-8111-111111111111', 'other', 1, 'NGN', now()) $$,
    '42501', NULL, 'anon cannot add an expense');
SELECT throws_ok($$ DELETE FROM public.expenses $$, '42501', NULL, 'anon cannot delete expenses');
RESET ROLE;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f1111111-1111-4111-8111-111111111111';

SELECT lives_ok(
    $$ INSERT INTO public.expenses (owner_id, electricity_event_id, category, amount, currency_code, occurred_at, description)
       VALUES ('f1111111-1111-4111-8111-111111111111', 'f3000000-0000-4000-8000-000000000001', 'generator_fuel', 12500.50, 'NGN', '2026-01-10 12:00+00', '10 litres') $$,
    'user can add an expense linked to their own outage');
SELECT lives_ok(
    $$ INSERT INTO public.expenses (owner_id, category, amount, currency_code, occurred_at)
       VALUES ('f1111111-1111-4111-8111-111111111111', 'other', 20, 'USD', '2026-01-11 12:00+00') $$,
    'user can add an expense without an outage');
SELECT is((SELECT amount FROM public.expenses WHERE category = 'generator_fuel'), 12500.50, 'the amount is stored exactly');

SELECT throws_ok(
    $$ INSERT INTO public.expenses (owner_id, category, amount, currency_code, occurred_at)
       VALUES ('f2222222-2222-4222-8222-222222222222', 'other', 1, 'NGN', now()) $$,
    '42501', NULL, 'user cannot add an expense for someone else');
SELECT throws_ok(
    $$ INSERT INTO public.expenses (owner_id, electricity_event_id, category, amount, currency_code, occurred_at)
       VALUES ('f1111111-1111-4111-8111-111111111111', 'f3000000-0000-4000-8000-000000000002', 'other', 1, 'NGN', now()) $$,
    '23503', NULL, 'user cannot link an expense to someone else''s outage');
SELECT throws_ok(
    $$ INSERT INTO public.expenses (owner_id, category, amount, currency_code, occurred_at)
       VALUES ('f1111111-1111-4111-8111-111111111111', 'other', 0, 'NGN', now()) $$,
    '23514', NULL, 'the amount must be more than zero');
SELECT throws_ok(
    $$ INSERT INTO public.expenses (owner_id, category, amount, currency_code, occurred_at)
       VALUES ('f1111111-1111-4111-8111-111111111111', 'groceries', 1, 'NGN', now()) $$,
    '23514', NULL, 'an unknown category is refused');
SELECT throws_ok(
    $$ UPDATE public.expenses SET owner_id = 'f2222222-2222-4222-8222-222222222222' $$,
    '42501', NULL, 'user cannot hand an expense to someone else');

-- Another person's row is invisible, so these change nothing instead of raising an error.
UPDATE public.expenses SET amount = 1 WHERE id = 'f4000000-0000-4000-8000-000000000002';
DELETE FROM public.expenses WHERE id = 'f4000000-0000-4000-8000-000000000002';
RESET ROLE;
SELECT is((SELECT amount FROM public.expenses WHERE id = 'f4000000-0000-4000-8000-000000000002'), 900::numeric, 'user cannot change or delete someone else''s expense');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'f1111111-1111-4111-8111-111111111111';
DELETE FROM public.expenses WHERE category = 'other';
SELECT is((SELECT count(*) FROM public.expenses), 1::bigint, 'user can delete their own expense');
DELETE FROM public.electricity_events WHERE id = 'f3000000-0000-4000-8000-000000000001';
SELECT results_eq(
    $$ SELECT electricity_event_id FROM public.expenses $$,
    $$ VALUES (NULL::uuid) $$,
    'deleting an outage keeps the expense and only removes the link');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
