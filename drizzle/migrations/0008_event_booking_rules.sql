-- No draft-event capacity is assumed. The organiser must explicitly open each event.
CREATE TABLE public.event_booking_rules (
  event_slug text PRIMARY KEY CHECK (event_slug ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 100000),
  enabled boolean NOT NULL DEFAULT false,
  open_at timestamptz,
  close_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (open_at IS NULL OR close_at IS NULL OR open_at < close_at)
);
ALTER TABLE public.event_booking_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_booking_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.event_booking_rules TO authenticated;
CREATE POLICY "organisers control event capacity" ON public.event_booking_rules TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE INDEX IF NOT EXISTS event_registrations_event_slug_idx ON public.event_registrations(event_slug);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.check_can_join(_user uuid, _event text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s record; rules public.event_booking_rules%ROWTYPE; cnt int; paid text;
BEGIN
  SELECT * INTO s FROM public.settings WHERE id=1;
  IF NOT COALESCE(s.registrations_open,false) THEN RAISE EXCEPTION 'Registrations are closed'; END IF;
  SELECT payment_status INTO paid FROM public.participants WHERE user_id=_user FOR UPDATE;
  IF paid IS DISTINCT FROM 'paid' THEN RAISE EXCEPTION 'Registration fee not paid yet'; END IF;
  IF EXISTS (SELECT 1 FROM public.event_registrations WHERE user_id=_user AND event_slug=_event)
    THEN RAISE EXCEPTION 'Already registered for this event'; END IF;
  SELECT count(*) INTO cnt FROM public.event_registrations WHERE user_id=_user;
  IF cnt >= s.max_events THEN RAISE EXCEPTION 'You can join at most % events', s.max_events; END IF;
  SELECT * INTO rules FROM public.event_booking_rules WHERE event_slug=_event FOR UPDATE;
  IF NOT FOUND OR NOT rules.enabled
    OR (rules.open_at IS NOT NULL AND clock_timestamp() < rules.open_at)
    OR (rules.close_at IS NOT NULL AND clock_timestamp() >= rules.close_at)
    THEN RAISE EXCEPTION 'This event is not open for registration'; END IF;
  -- Event lock is held until the caller inserts its registration and commits.
  SELECT count(*) INTO cnt FROM public.event_registrations WHERE event_slug=_event;
  IF cnt >= rules.capacity THEN RAISE EXCEPTION 'This event is full'; END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.check_can_join(uuid,text) FROM PUBLIC, anon, authenticated;
