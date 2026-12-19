-- PulseCheck Web Push: where each person's browsers can be reached, and the hourly target list.
--
-- A subscription is a browser's push endpoint plus its two public encryption keys. It says nothing
-- about the person's area. People read and remove only their own subscriptions; saving goes
-- through pulsecheck_push_subscribe so that a browser moves to whoever subscribed on it last.
-- The hourly sender (service_role, server side only) reads targets through
-- pulsecheck_push_targets, which never returns areas or locations.

-- Whether an endpoint belongs to a browser push service. The hourly sender POSTs to every saved
-- endpoint, so accepting any HTTPS URL would let a signed-in person point it at arbitrary servers.
-- Only these services are accepted, on the default port, with no user-info or fragment:
--   Chrome, Edge, Opera, Samsung Internet (Firebase Cloud Messaging): fcm.googleapis.com
--   Firefox (Mozilla autopush):                                    updates.push.services.mozilla.com
--   Safari on macOS, iPhone and iPad (Apple Push):                 web.push.apple.com, *.push.apple.com
--   Legacy Edge (Windows Push Notification Services):              *.notify.windows.com
-- supabase/functions/_shared/pushEndpoint.ts mirrors this list for the Edge Function, which checks
-- again before every send; keep the two in step.
CREATE FUNCTION public.pulsecheck_push_endpoint_allowed(p_endpoint text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $function$
    SELECT length(p_endpoint) <= 1024
       AND p_endpoint !~ '[[:space:]#]'
       AND coalesce(
           pg_catalog.lower(pg_catalog.substring(p_endpoint, '^https://([A-Za-z0-9.-]+)(?::443)?/'))
               ~ '^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|[a-z0-9-]+(\.[a-z0-9-]+)*\.notify\.windows\.com)$',
           false
       );
$function$;

COMMENT ON FUNCTION public.pulsecheck_push_endpoint_allowed(text) IS
    'True only for HTTPS endpoints of the browser push services PulseCheck sends to.';

REVOKE ALL ON FUNCTION public.pulsecheck_push_endpoint_allowed(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pulsecheck_push_endpoint_allowed(text) TO authenticated, service_role;

CREATE TABLE public.push_subscriptions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    endpoint text NOT NULL UNIQUE
        CONSTRAINT push_subscriptions_endpoint_push_service_check
        CHECK (public.pulsecheck_push_endpoint_allowed(endpoint)),
    p256dh text NOT NULL CHECK (p256dh ~ '^[A-Za-z0-9_-]{80,100}={0,2}$'),
    auth text NOT NULL CHECK (auth ~ '^[A-Za-z0-9_-]{16,40}={0,2}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    last_sent_at timestamptz,
    failure_count integer NOT NULL DEFAULT 0 CHECK (failure_count >= 0)
);

CREATE INDEX push_subscriptions_user_idx ON public.push_subscriptions (user_id);

CREATE TRIGGER push_subscriptions_set_updated_at
    BEFORE UPDATE ON public.push_subscriptions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.push_subscriptions FROM PUBLIC, anon, authenticated, service_role;

-- People see which of their browsers are subscribed and can remove them. The keys stay unreadable.
GRANT SELECT (id, endpoint, created_at, last_sent_at) ON public.push_subscriptions TO authenticated;
GRANT DELETE ON public.push_subscriptions TO authenticated;

-- The sender records results and removes subscriptions the push service has dropped.
GRANT SELECT ON public.push_subscriptions TO service_role;
GRANT UPDATE (last_sent_at, failure_count) ON public.push_subscriptions TO service_role;
GRANT DELETE ON public.push_subscriptions TO service_role;

CREATE POLICY push_subscriptions_select_own
    ON public.push_subscriptions FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);
CREATE POLICY push_subscriptions_delete_own
    ON public.push_subscriptions FOR DELETE TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- Saves this browser's subscription for the caller. If the browser was subscribed under another
-- account (a shared device), it moves to the caller: a browser has one subscription, and the
-- person who last turned notifications on there is the one it should reach. Each person keeps at
-- most 10 browsers; the oldest beyond that are removed.
CREATE FUNCTION public.pulsecheck_push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_user uuid := auth.uid();
    v_id uuid;
BEGIN
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'pulsecheck: sign in to turn on notifications' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.push_subscriptions AS subscription (user_id, endpoint, p256dh, auth)
    VALUES (v_user, p_endpoint, p_p256dh, p_auth)
    ON CONFLICT (endpoint) DO UPDATE
        SET user_id = excluded.user_id,
            p256dh = excluded.p256dh,
            auth = excluded.auth,
            failure_count = 0
    RETURNING subscription.id INTO v_id;

    DELETE FROM public.push_subscriptions AS old
    WHERE old.user_id = v_user
      AND old.id IN (
          SELECT kept.id FROM public.push_subscriptions AS kept
          WHERE kept.user_id = v_user
          ORDER BY kept.updated_at DESC, kept.created_at DESC
          OFFSET 10
      );

    RETURN v_id;
END;
$function$;

COMMENT ON FUNCTION public.pulsecheck_push_subscribe(text, text, text) IS
    'Saves the caller''s browser push subscription for PulseCheck notifications.';

REVOKE ALL ON FUNCTION public.pulsecheck_push_subscribe(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pulsecheck_push_subscribe(text, text, text) TO authenticated;

-- The browsers to notify that a new hourly check-in is open: people with a saved area who have not
-- already answered a check-in for that hour. Returns only what sending needs.
CREATE FUNCTION public.pulsecheck_push_targets(p_at timestamptz DEFAULT pg_catalog.now())
RETURNS TABLE (subscription_id uuid, endpoint text, p256dh text, auth text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
    SELECT subscription.id, subscription.endpoint, subscription.p256dh, subscription.auth
    FROM public.push_subscriptions AS subscription
    WHERE EXISTS (
        SELECT 1 FROM public.user_locations AS location
        WHERE location.owner_id = subscription.user_id
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.pulsecheck_assignments AS assignment
        JOIN public.pulsecheck_prompts AS prompt ON prompt.id = assignment.prompt_id
        WHERE assignment.user_id = subscription.user_id
          AND assignment.status = 'responded'
          AND prompt.scheduled_at = pg_catalog.date_trunc('hour', p_at)
    )
    ORDER BY subscription.created_at;
$function$;

COMMENT ON FUNCTION public.pulsecheck_push_targets(timestamptz) IS
    'Server-side only: push subscriptions to notify for the PulseCheck hour containing p_at.';

REVOKE ALL ON FUNCTION public.pulsecheck_push_targets(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pulsecheck_push_targets(timestamptz) TO service_role;
