-- Staging foundation only. The live checkout does not call these service-only functions.
CREATE TABLE public.checkout_seat_holds (
  participant_id uuid NOT NULL REFERENCES public.participants(user_id) ON DELETE CASCADE,
  event_slug text NOT NULL REFERENCES public.event_booking_rules(event_slug) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (participant_id,event_slug)
);
CREATE INDEX checkout_seat_holds_active_idx ON public.checkout_seat_holds(event_slug,expires_at);
ALTER TABLE public.checkout_seat_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkout_seat_holds FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE FUNCTION public.reserve_checkout_seats(account_id uuid, event_slugs text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.settings%ROWTYPE; p public.participants%ROWTYPE; rule public.event_booking_rules%ROWTYPE;
  existing_count integer; claimed_count integer;
  prior_slugs text[]; requested text[]; slug text;
  hold_start timestamptz; deadline timestamptz; prior_deadline timestamptz;
BEGIN
  IF event_slugs IS NULL OR cardinality(event_slugs) NOT BETWEEN 1 AND 50
    OR EXISTS(SELECT 1 FROM unnest(event_slugs) AS e(slug) WHERE e.slug IS NULL OR e.slug !~ '^[a-z0-9][a-z0-9-]{0,59}$')
  THEN RAISE EXCEPTION 'Choose at least one valid event'; END IF;
  SELECT array_agg(DISTINCT e.slug ORDER BY e.slug) INTO requested FROM unnest(event_slugs) e(slug);
  IF cardinality(requested) <> cardinality(event_slugs) THEN RAISE EXCEPTION 'An event can only be selected once'; END IF;
  SELECT * INTO s FROM public.settings WHERE id=1;
  IF NOT COALESCE(s.registrations_open,false) THEN RAISE EXCEPTION 'Registrations are closed'; END IF;
  SELECT * INTO p FROM public.participants WHERE user_id=account_id FOR UPDATE;
  IF NOT FOUND OR p.payment_status NOT IN ('pending','failed')
    OR trim(p.full_name)='' OR trim(p.college)='' THEN
    RAISE EXCEPTION 'An unpaid account with a completed name and college is required';
  END IF;
  hold_start := clock_timestamp();
  SELECT array_agg(h.event_slug ORDER BY h.event_slug),min(h.expires_at)
    INTO prior_slugs,prior_deadline FROM public.checkout_seat_holds h
    WHERE h.participant_id=account_id AND h.expires_at>hold_start;
  IF prior_deadline IS NOT NULL THEN
    IF prior_slugs IS DISTINCT FROM requested THEN RAISE EXCEPTION 'Release the existing reservation before choosing different events'; END IF;
    RETURN jsonb_build_object('events',prior_slugs,'expiresAt',prior_deadline);
  END IF;
  SELECT count(*) INTO existing_count FROM public.event_registrations WHERE user_id=account_id;
  IF existing_count+cardinality(requested)>s.max_events THEN RAISE EXCEPTION 'Event limit exceeded'; END IF;
  IF EXISTS(SELECT 1 FROM public.event_registrations WHERE user_id=account_id AND event_slug=ANY(requested))
    THEN RAISE EXCEPTION 'One or more events are already registered'; END IF;
  -- Every multi-event request acquires event row locks in the same order.
  PERFORM r.event_slug FROM public.event_booking_rules r WHERE r.event_slug=ANY(requested)
    ORDER BY r.event_slug FOR UPDATE;
  hold_start:=clock_timestamp();
  deadline:=hold_start+interval '15 minutes';
  FOREACH slug IN ARRAY requested LOOP
    SELECT * INTO rule FROM public.event_booking_rules WHERE event_slug=slug;
    IF NOT FOUND OR NOT rule.enabled OR (rule.open_at IS NOT NULL AND hold_start<rule.open_at)
      OR (rule.close_at IS NOT NULL AND hold_start>=rule.close_at) THEN RAISE EXCEPTION 'One or more events are not open'; END IF;
    SELECT (SELECT count(*) FROM public.event_registrations r WHERE r.event_slug=slug)
         + (SELECT count(*) FROM public.checkout_seat_holds h WHERE h.event_slug=slug AND h.expires_at>hold_start)
      INTO claimed_count;
    IF claimed_count>=rule.capacity THEN RAISE EXCEPTION 'One or more events are full'; END IF;
    IF rule.close_at IS NOT NULL THEN deadline:=least(deadline,rule.close_at); END IF;
  END LOOP;
  DELETE FROM public.checkout_seat_holds WHERE participant_id=account_id;
  INSERT INTO public.checkout_seat_holds(participant_id,event_slug,expires_at)
    SELECT account_id,e.slug,deadline FROM unnest(requested) e(slug);
  RETURN jsonb_build_object('events',requested,'expiresAt',deadline);
END;
$$;
CREATE FUNCTION public.release_checkout_seats(account_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE released integer;
BEGIN
  PERFORM 1 FROM public.participants WHERE user_id=account_id FOR UPDATE;
  DELETE FROM public.checkout_seat_holds WHERE participant_id=account_id;
  GET DIAGNOSTICS released=ROW_COUNT;
  RETURN released;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reserve_checkout_seats(uuid,text[]), public.release_checkout_seats(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_checkout_seats(uuid,text[]), public.release_checkout_seats(uuid) TO service_role;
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
  IF NOT FOUND OR NOT rules.enabled OR (rules.open_at IS NOT NULL AND clock_timestamp()<rules.open_at)
    OR (rules.close_at IS NOT NULL AND clock_timestamp()>=rules.close_at) THEN RAISE EXCEPTION 'This event is not open for registration'; END IF;
  SELECT (SELECT count(*) FROM public.event_registrations WHERE event_slug=_event)
       + (SELECT count(*) FROM public.checkout_seat_holds WHERE event_slug=_event AND participant_id<>_user AND expires_at>clock_timestamp())
    INTO cnt;
  IF cnt >= rules.capacity THEN RAISE EXCEPTION 'This event is full'; END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.check_can_join(uuid,text) FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.consume_checkout_hold()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  DELETE FROM public.checkout_seat_holds WHERE participant_id=NEW.user_id AND event_slug=NEW.event_slug;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.consume_checkout_hold() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER consume_checkout_hold AFTER INSERT ON public.event_registrations
  FOR EACH ROW EXECUTE FUNCTION public.consume_checkout_hold();
