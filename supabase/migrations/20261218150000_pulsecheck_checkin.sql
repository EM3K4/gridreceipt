-- PulseCheck check-in delivery.
--
-- The initial schema lets only trusted server code create prompts and assignments, and nothing
-- does that yet. This function is that trusted step, scoped to the caller: a signed-in person
-- joins the current hourly check-in for an area they have saved in user_locations. It never
-- touches responses; those are still inserted by the client under the existing RLS policy, which
-- enforces ownership, delivery, the prompt window and cancellation, and the unique constraint
-- that allows one response per assignment.
--
-- Rules:
--   * Check-ins run in fixed one-hour windows per area. Everyone in an area who checks in during
--     the same hour shares one prompt, so their snapshots can later be summarised together.
--   * A person gets at most one assignment per prompt (existing unique constraint).
--   * A closed, cancelled or already-expired prompt for the current hour is never reopened.
--   * The caller must have saved the area; other areas are refused.
--   * The result includes the database clock (server_time), so the client can send an observation
--     time the response policy accepts even when the device clock runs ahead of the server.

CREATE FUNCTION public.pulsecheck_join_current_checkin(p_area_id uuid)
RETURNS TABLE (
    assignment_id uuid,
    prompt_id uuid,
    area_id uuid,
    scheduled_at timestamptz,
    expires_at timestamptz,
    assignment_status text,
    delivered_at timestamptz,
    responded_at timestamptz,
    server_time timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
#variable_conflict use_column
DECLARE
    v_user uuid := auth.uid();
    v_now timestamptz := pg_catalog.now();
    v_start timestamptz := pg_catalog.date_trunc('hour', pg_catalog.now());
    v_prompt uuid;
    v_prompt_status text;
    v_prompt_expires timestamptz;
BEGIN
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'pulsecheck: sign in to check in' USING ERRCODE = '42501';
    END IF;

    IF p_area_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.user_locations AS location
        WHERE location.owner_id = v_user
          AND location.area_id = p_area_id
    ) THEN
        RAISE EXCEPTION 'pulsecheck: area is not one of your saved areas' USING ERRCODE = '42501';
    END IF;

    -- Serialises concurrent first check-ins for the same area and hour, so only one prompt is created.
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('pulsecheck:' || p_area_id::text || ':' || v_start::text, 0)
    );

    SELECT prompt.id, prompt.status, prompt.expires_at
    INTO v_prompt, v_prompt_status, v_prompt_expires
    FROM public.pulsecheck_prompts AS prompt
    WHERE prompt.area_id = p_area_id
      AND prompt.scheduled_at = v_start
    ORDER BY (prompt.status IN ('scheduled', 'open')) DESC, prompt.created_at
    LIMIT 1;

    IF v_prompt IS NOT NULL AND (v_prompt_status NOT IN ('scheduled', 'open') OR v_prompt_expires <= v_now) THEN
        RAISE EXCEPTION 'pulsecheck: the check-in for this hour is closed' USING ERRCODE = '55000';
    END IF;

    IF v_prompt IS NULL THEN
        INSERT INTO public.pulsecheck_prompts (area_id, scheduled_at, expires_at, status)
        VALUES (p_area_id, v_start, v_start + interval '1 hour', 'open')
        RETURNING id INTO v_prompt;
    END IF;

    -- An assignment that trusted code created but never delivered is delivered now; any other
    -- existing assignment (delivered, responded, expired, cancelled) is left exactly as it is.
    INSERT INTO public.pulsecheck_assignments AS existing (prompt_id, user_id, delivered_at, status)
    VALUES (v_prompt, v_user, v_now, 'delivered')
    ON CONFLICT ON CONSTRAINT pulsecheck_assignments_prompt_user_unique DO UPDATE
        SET delivered_at = EXCLUDED.delivered_at, status = 'delivered'
        WHERE existing.status = 'assigned';

    RETURN QUERY
    SELECT
        assignment.id,
        prompt.id,
        prompt.area_id,
        prompt.scheduled_at,
        prompt.expires_at,
        assignment.status,
        assignment.delivered_at,
        assignment.responded_at,
        pg_catalog.statement_timestamp()
    FROM public.pulsecheck_assignments AS assignment
    JOIN public.pulsecheck_prompts AS prompt ON prompt.id = assignment.prompt_id
    WHERE assignment.prompt_id = v_prompt
      AND assignment.user_id = v_user;
END;
$function$;

COMMENT ON FUNCTION public.pulsecheck_join_current_checkin(uuid) IS
    'Joins the caller to the current hourly PulseCheck prompt for one of their saved areas. Returns only the caller''s own assignment.';

REVOKE ALL ON FUNCTION public.pulsecheck_join_current_checkin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pulsecheck_join_current_checkin(uuid) TO authenticated;
