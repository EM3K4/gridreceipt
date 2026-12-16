-- GridReceipt initial database schema.
-- This migration is intended for local review and testing before any remote apply.

CREATE TABLE public.profiles (
    id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
    display_name text NOT NULL CHECK (length(btrim(display_name)) > 0),
    account_type text NOT NULL DEFAULT 'household'
        CHECK (account_type IN ('household', 'business')),
    avatar_url text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.areas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    country_code text NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
    country_name text NOT NULL CHECK (length(btrim(country_name)) > 0),
    administrative_region text NOT NULL CHECK (length(btrim(administrative_region)) > 0),
    locality text NOT NULL CHECK (length(btrim(locality)) > 0),
    neighborhood_name text CHECK (
        neighborhood_name IS NULL OR length(btrim(neighborhood_name)) > 0
    ),
    centroid_latitude numeric(9, 6),
    centroid_longitude numeric(9, 6),
    parent_area_id uuid REFERENCES public.areas (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT areas_scoped_name_unique UNIQUE NULLS NOT DISTINCT (
        country_code,
        administrative_region,
        locality,
        neighborhood_name
    ),
    CONSTRAINT areas_centroid_pair_check CHECK (
        (centroid_latitude IS NULL) = (centroid_longitude IS NULL)
    ),
    CONSTRAINT areas_centroid_latitude_check CHECK (
        centroid_latitude IS NULL OR centroid_latitude BETWEEN -90 AND 90
    ),
    CONSTRAINT areas_centroid_longitude_check CHECK (
        centroid_longitude IS NULL OR centroid_longitude BETWEEN -180 AND 180
    ),
    CONSTRAINT areas_parent_not_self_check CHECK (
        parent_area_id IS NULL OR parent_area_id <> id
    )
);

CREATE TABLE public.user_locations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    area_id uuid NOT NULL REFERENCES public.areas (id) ON DELETE RESTRICT,
    latitude numeric(9, 6),
    longitude numeric(9, 6),
    location_label text CHECK (
        location_label IS NULL OR length(btrim(location_label)) > 0
    ),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT user_locations_id_owner_unique UNIQUE (id, owner_id),
    CONSTRAINT user_locations_coordinate_pair_check CHECK (
        (latitude IS NULL) = (longitude IS NULL)
    ),
    CONSTRAINT user_locations_latitude_check CHECK (
        latitude IS NULL OR latitude BETWEEN -90 AND 90
    ),
    CONSTRAINT user_locations_longitude_check CHECK (
        longitude IS NULL OR longitude BETWEEN -180 AND 180
    )
);

CREATE TABLE public.electricity_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    area_id uuid NOT NULL REFERENCES public.areas (id) ON DELETE RESTRICT,
    -- One row represents one outage; restoration updates restored_at.
    started_at timestamptz NOT NULL,
    restored_at timestamptz,
    reported_at timestamptz NOT NULL DEFAULT now(),
    source_type text NOT NULL DEFAULT 'manual'
        CHECK (source_type IN ('manual', 'historical')),
    description text,
    location_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT electricity_events_id_owner_unique UNIQUE (id, owner_id),
    CONSTRAINT electricity_events_location_owner_fk
        FOREIGN KEY (location_id, owner_id)
        REFERENCES public.user_locations (id, owner_id)
        ON DELETE SET NULL (location_id),
    CONSTRAINT electricity_events_interval_check CHECK (
        restored_at IS NULL OR restored_at >= started_at
    ),
    CONSTRAINT electricity_events_reported_after_start_check CHECK (
        reported_at >= started_at
    )
);

CREATE TABLE public.expenses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    electricity_event_id uuid,
    category text NOT NULL CHECK (
        category IN (
            'generator_fuel',
            'maintenance',
            'alternative_electricity_purchase',
            'other'
        )
    ),
    amount numeric(20, 6) NOT NULL CHECK (amount > 0),
    currency_code text NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    occurred_at timestamptz NOT NULL,
    description text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT expenses_event_owner_fk
        FOREIGN KEY (electricity_event_id, owner_id)
        REFERENCES public.electricity_events (id, owner_id)
        ON DELETE SET NULL (electricity_event_id)
);

CREATE TABLE public.business_impact (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    electricity_event_id uuid NOT NULL,
    productive_hours_lost numeric(10, 2) NOT NULL
        CHECK (productive_hours_lost >= 0),
    operations_stopped boolean NOT NULL,
    estimated_financial_impact numeric(20, 6)
        CHECK (estimated_financial_impact IS NULL OR estimated_financial_impact >= 0),
    estimated_impact_currency_code text
        CHECK (
            estimated_impact_currency_code IS NULL
            OR estimated_impact_currency_code ~ '^[A-Z]{3}$'
        ),
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT business_impact_event_owner_fk
        FOREIGN KEY (electricity_event_id, owner_id)
        REFERENCES public.electricity_events (id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT business_impact_currency_pair_check CHECK (
        (estimated_financial_impact IS NULL)
        = (estimated_impact_currency_code IS NULL)
    )
);

CREATE TABLE public.pulsecheck_prompts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    area_id uuid NOT NULL REFERENCES public.areas (id) ON DELETE RESTRICT,
    scheduled_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'open', 'closed', 'cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pulsecheck_prompts_expiry_check CHECK (expires_at > scheduled_at)
);

CREATE TABLE public.pulsecheck_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    prompt_id uuid NOT NULL
        REFERENCES public.pulsecheck_prompts (id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    delivered_at timestamptz,
    responded_at timestamptz,
    status text NOT NULL DEFAULT 'assigned'
        CHECK (status IN ('assigned', 'delivered', 'responded', 'expired', 'cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pulsecheck_assignments_prompt_user_unique UNIQUE (prompt_id, user_id),
    CONSTRAINT pulsecheck_assignments_id_user_unique UNIQUE (id, user_id),
    CONSTRAINT pulsecheck_assignments_response_time_check CHECK (
        responded_at IS NULL OR
        (delivered_at IS NOT NULL AND responded_at >= delivered_at)
    ),
    CONSTRAINT pulsecheck_assignments_delivery_status_check CHECK (
        (status <> 'assigned' OR delivered_at IS NULL)
        AND (status NOT IN ('delivered', 'responded') OR delivered_at IS NOT NULL)
    ),
    CONSTRAINT pulsecheck_assignments_status_time_check CHECK (
        (status = 'responded') = (responded_at IS NOT NULL)
    )
);

CREATE TABLE public.pulsecheck_responses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    assignment_id uuid NOT NULL,
    respondent_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    response_value text NOT NULL
        CHECK (response_value IN ('electricity_available', 'no_electricity', 'unsure')),
    observed_at timestamptz NOT NULL,
    submitted_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pulsecheck_responses_one_per_assignment UNIQUE (assignment_id),
    CONSTRAINT pulsecheck_responses_assignment_respondent_fk
        FOREIGN KEY (assignment_id, respondent_id)
        REFERENCES public.pulsecheck_assignments (id, user_id)
        ON DELETE CASCADE
);

COMMENT ON COLUMN public.expenses.currency_code IS
    'Uppercase ISO 4217 alpha-3 currency code format; catalog membership is not hard-coded.';
COMMENT ON COLUMN public.business_impact.estimated_financial_impact IS
    'User-entered estimate only; it is not a verified or settled loss.';
COMMENT ON COLUMN public.business_impact.estimated_impact_currency_code IS
    'Uppercase ISO 4217 alpha-3 currency code format for the user-entered estimate.';
COMMENT ON COLUMN public.electricity_events.reported_at IS
    'When this report was submitted; distinct from the event occurrence time.';
COMMENT ON COLUMN public.pulsecheck_responses.observed_at IS
    'When the respondent observed the electricity state; may predate offline synchronization.';
COMMENT ON COLUMN public.pulsecheck_responses.submitted_at IS
    'Database submission time, defaulted by PostgreSQL and not client-writable.';

CREATE INDEX areas_parent_area_id_idx ON public.areas (parent_area_id);
CREATE INDEX user_locations_owner_created_at_idx
    ON public.user_locations (owner_id, created_at DESC);
CREATE INDEX user_locations_area_id_idx ON public.user_locations (area_id);
CREATE INDEX electricity_events_owner_started_at_idx
    ON public.electricity_events (owner_id, started_at DESC);
CREATE INDEX electricity_events_area_started_at_idx
    ON public.electricity_events (area_id, started_at DESC);
CREATE INDEX electricity_events_location_owner_idx
    ON public.electricity_events (location_id, owner_id)
    WHERE location_id IS NOT NULL;
CREATE INDEX expenses_owner_occurred_at_idx
    ON public.expenses (owner_id, occurred_at DESC);
CREATE INDEX expenses_event_owner_idx
    ON public.expenses (electricity_event_id, owner_id)
    WHERE electricity_event_id IS NOT NULL;
CREATE INDEX business_impact_owner_created_at_idx
    ON public.business_impact (owner_id, created_at DESC);
CREATE INDEX business_impact_event_owner_idx
    ON public.business_impact (electricity_event_id, owner_id);
CREATE INDEX pulsecheck_prompts_area_schedule_idx
    ON public.pulsecheck_prompts (area_id, scheduled_at);
CREATE INDEX pulsecheck_prompts_status_schedule_idx
    ON public.pulsecheck_prompts (status, scheduled_at);
CREATE INDEX pulsecheck_assignments_user_status_created_idx
    ON public.pulsecheck_assignments (user_id, status, created_at DESC);
CREATE INDEX pulsecheck_responses_respondent_submitted_idx
    ON public.pulsecheck_responses (respondent_id, submitted_at DESC);

CREATE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
    NEW.updated_at := pg_catalog.clock_timestamp();
    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER profiles_set_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER areas_set_updated_at
    BEFORE UPDATE ON public.areas
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER user_locations_set_updated_at
    BEFORE UPDATE ON public.user_locations
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER electricity_events_set_updated_at
    BEFORE UPDATE ON public.electricity_events
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER expenses_set_updated_at
    BEFORE UPDATE ON public.expenses
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER business_impact_set_updated_at
    BEFORE UPDATE ON public.business_impact
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER pulsecheck_prompts_set_updated_at
    BEFORE UPDATE ON public.pulsecheck_prompts
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER pulsecheck_assignments_set_updated_at
    BEFORE UPDATE ON public.pulsecheck_assignments
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE FUNCTION public.mark_pulsecheck_assignment_responded()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
    UPDATE public.pulsecheck_assignments
    SET status = 'responded', responded_at = NEW.submitted_at
    WHERE id = NEW.assignment_id
      AND user_id = NEW.respondent_id
      AND delivered_at IS NOT NULL
      AND status IN ('delivered', 'expired');
    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_pulsecheck_assignment_responded()
    FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER pulsecheck_responses_mark_assignment_responded
    AFTER INSERT ON public.pulsecheck_responses
    FOR EACH ROW EXECUTE FUNCTION public.mark_pulsecheck_assignment_responded();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.electricity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_impact ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pulsecheck_prompts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pulsecheck_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pulsecheck_responses ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.profiles,
    public.areas,
    public.user_locations,
    public.electricity_events,
    public.expenses,
    public.business_impact,
    public.pulsecheck_prompts,
    public.pulsecheck_assignments,
    public.pulsecheck_responses
FROM PUBLIC, anon, authenticated, service_role;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT ON public.profiles TO authenticated;
GRANT INSERT (id, display_name, avatar_url)
    ON public.profiles TO authenticated;
-- Clients cannot assign or change account type; trusted server operations may promote it.
GRANT UPDATE (display_name, avatar_url)
    ON public.profiles TO authenticated;
GRANT SELECT ON public.areas TO anon, authenticated;
GRANT SELECT, DELETE ON public.user_locations TO authenticated;
GRANT INSERT (owner_id, area_id, latitude, longitude, location_label)
    ON public.user_locations TO authenticated;
GRANT UPDATE (area_id, latitude, longitude, location_label)
    ON public.user_locations TO authenticated;
GRANT SELECT, DELETE ON public.electricity_events TO authenticated;
GRANT INSERT (
    owner_id,
    area_id,
    started_at,
    restored_at,
    source_type,
    description,
    location_id
) ON public.electricity_events TO authenticated;
GRANT UPDATE (
    area_id,
    started_at,
    restored_at,
    source_type,
    description,
    location_id
) ON public.electricity_events TO authenticated;
GRANT SELECT, DELETE ON public.expenses TO authenticated;
GRANT INSERT (
    owner_id,
    electricity_event_id,
    category,
    amount,
    currency_code,
    occurred_at,
    description
) ON public.expenses TO authenticated;
GRANT UPDATE (
    electricity_event_id,
    category,
    amount,
    currency_code,
    occurred_at,
    description
) ON public.expenses TO authenticated;
GRANT SELECT, DELETE ON public.business_impact TO authenticated;
GRANT INSERT (
    owner_id,
    electricity_event_id,
    productive_hours_lost,
    operations_stopped,
    estimated_financial_impact,
    estimated_impact_currency_code,
    notes
) ON public.business_impact TO authenticated;
GRANT UPDATE (
    electricity_event_id,
    productive_hours_lost,
    operations_stopped,
    estimated_financial_impact,
    estimated_impact_currency_code,
    notes
) ON public.business_impact TO authenticated;
GRANT SELECT ON public.pulsecheck_prompts TO authenticated;
GRANT SELECT ON public.pulsecheck_assignments TO authenticated;
GRANT UPDATE (status, responded_at) ON public.pulsecheck_assignments TO authenticated;
GRANT SELECT ON public.pulsecheck_responses TO authenticated;
GRANT INSERT (
    assignment_id,
    respondent_id,
    response_value,
    observed_at
) ON public.pulsecheck_responses TO authenticated;

-- Trusted server-side access only; service_role can assign account types and
-- read PulseCheck responses/assignments. Never expose it to a browser/client.
GRANT SELECT (id) ON public.profiles TO service_role;
GRANT UPDATE (account_type) ON public.profiles TO service_role;
GRANT SELECT ON public.areas TO service_role;
GRANT INSERT (
    country_code,
    country_name,
    administrative_region,
    locality,
    neighborhood_name,
    centroid_latitude,
    centroid_longitude,
    parent_area_id
) ON public.areas TO service_role;
GRANT UPDATE (
    country_code,
    country_name,
    administrative_region,
    locality,
    neighborhood_name,
    centroid_latitude,
    centroid_longitude,
    parent_area_id
) ON public.areas TO service_role;
GRANT SELECT ON public.pulsecheck_prompts TO service_role;
GRANT INSERT (area_id, scheduled_at, expires_at, status)
    ON public.pulsecheck_prompts TO service_role;
GRANT UPDATE (area_id, scheduled_at, expires_at, status)
    ON public.pulsecheck_prompts TO service_role;
GRANT SELECT ON public.pulsecheck_assignments TO service_role;
GRANT INSERT (prompt_id, user_id, delivered_at, responded_at, status)
    ON public.pulsecheck_assignments TO service_role;
GRANT UPDATE (prompt_id, user_id, delivered_at, responded_at, status)
    ON public.pulsecheck_assignments TO service_role;
GRANT SELECT ON public.pulsecheck_responses TO service_role;

CREATE POLICY profiles_select_own
    ON public.profiles FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = id);
CREATE POLICY profiles_insert_own
    ON public.profiles FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = id);
CREATE POLICY profiles_update_own
    ON public.profiles FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = id)
    WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY areas_read_only_public
    ON public.areas FOR SELECT TO anon, authenticated
    USING (true);

CREATE POLICY user_locations_owner_all
    ON public.user_locations FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = owner_id)
    WITH CHECK ((SELECT auth.uid()) = owner_id);

CREATE POLICY electricity_events_owner_all
    ON public.electricity_events FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = owner_id)
    WITH CHECK ((SELECT auth.uid()) = owner_id);

CREATE POLICY expenses_owner_all
    ON public.expenses FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = owner_id)
    WITH CHECK ((SELECT auth.uid()) = owner_id);

CREATE POLICY business_impact_select_own
    ON public.business_impact FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = owner_id);
CREATE POLICY business_impact_delete_own
    ON public.business_impact FOR DELETE TO authenticated
    USING ((SELECT auth.uid()) = owner_id);
CREATE POLICY business_impact_insert_business_owner
    ON public.business_impact FOR INSERT TO authenticated
    WITH CHECK (
        owner_id = (SELECT auth.uid())
        AND EXISTS (
            SELECT 1
            FROM public.profiles AS profile
            WHERE profile.id = business_impact.owner_id
              AND profile.account_type = 'business'
        )
    );
CREATE POLICY business_impact_update_business_owner
    ON public.business_impact FOR UPDATE TO authenticated
    USING (
        owner_id = (SELECT auth.uid())
        AND EXISTS (
            SELECT 1
            FROM public.profiles AS profile
            WHERE profile.id = business_impact.owner_id
              AND profile.account_type = 'business'
        )
    )
    WITH CHECK (
        owner_id = (SELECT auth.uid())
        AND EXISTS (
            SELECT 1
            FROM public.profiles AS profile
            WHERE profile.id = business_impact.owner_id
              AND profile.account_type = 'business'
        )
    );

CREATE POLICY pulsecheck_prompts_read_assigned
    ON public.pulsecheck_prompts FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.pulsecheck_assignments AS assignment
            WHERE assignment.prompt_id = pulsecheck_prompts.id
              AND assignment.user_id = (SELECT auth.uid())
        )
    );

CREATE POLICY pulsecheck_assignments_read_own
    ON public.pulsecheck_assignments FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);
CREATE POLICY pulsecheck_assignments_mark_own_response
    ON public.pulsecheck_assignments FOR UPDATE TO authenticated
    USING (
        (SELECT auth.uid()) = user_id
        AND status IN ('assigned', 'delivered', 'expired')
    )
    WITH CHECK (
        (SELECT auth.uid()) = user_id
        AND status = 'responded'
        AND responded_at IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.pulsecheck_responses AS response
            WHERE response.assignment_id = pulsecheck_assignments.id
              AND response.respondent_id = (SELECT auth.uid())
              AND response.submitted_at = pulsecheck_assignments.responded_at
        )
    );

CREATE POLICY pulsecheck_responses_read_own
    ON public.pulsecheck_responses FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = respondent_id);
CREATE POLICY pulsecheck_responses_insert_own_assignment
    ON public.pulsecheck_responses FOR INSERT TO authenticated
    WITH CHECK (
        respondent_id = (SELECT auth.uid())
        AND EXISTS (
            SELECT 1
            FROM public.pulsecheck_assignments AS assignment
            JOIN public.pulsecheck_prompts AS prompt
              ON prompt.id = assignment.prompt_id
            WHERE assignment.id = pulsecheck_responses.assignment_id
              AND assignment.user_id = (SELECT auth.uid())
              AND assignment.status IN ('delivered', 'expired')
              AND assignment.delivered_at IS NOT NULL
              AND prompt.status <> 'cancelled'
              AND pulsecheck_responses.observed_at >= prompt.scheduled_at
              AND pulsecheck_responses.observed_at < prompt.expires_at
              AND pulsecheck_responses.observed_at <= pg_catalog.statement_timestamp()
        )
    );
