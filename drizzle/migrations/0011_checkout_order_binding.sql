-- Staging foundation for individual general-pass checkout. The Razorpay
-- handlers do not call these functions yet. Never use these for team pricing.
ALTER TABLE public.event_booking_rules
  ADD COLUMN general_checkout_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE public.checkout_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id uuid NOT NULL REFERENCES public.participants(user_id),
  event_slugs text[] NOT NULL CHECK (cardinality(event_slugs) > 0),
  amount_paise integer NOT NULL CHECK (amount_paise > 0 AND mod(amount_paise, 100) = 0),
  expires_at timestamptz NOT NULL,
  gateway_order_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX checkout_attempt_participant_expiry ON public.checkout_attempts(participant_id, expires_at DESC);

CREATE TABLE public.checkout_captures (
  payment_id text PRIMARY KEY,
  attempt_id uuid NOT NULL REFERENCES public.checkout_attempts(id),
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  outcome text NOT NULL CHECK (outcome IN ('confirmed', 'needs_review')),
  detail text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX checkout_capture_attempt_idx ON public.checkout_captures(attempt_id);
ALTER TABLE public.checkout_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_captures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkout_attempts, public.checkout_captures FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE FUNCTION public.begin_general_checkout(account_id uuid, event_slugs text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.participants%ROWTYPE; a public.checkout_attempts%ROWTYPE; hold jsonb;
  selections text[]; hold_until timestamptz; fee integer;
BEGIN
  -- All paths serialize on the same participant before locking events.
  SELECT * INTO p FROM public.participants WHERE user_id=account_id FOR UPDATE;
  IF NOT FOUND OR p.payment_status NOT IN ('pending','failed') OR trim(p.phone)='' THEN
    RAISE EXCEPTION 'An unpaid account with a completed profile is required';
  END IF;
  IF p.razorpay_order_id IS NOT NULL THEN
    RAISE EXCEPTION 'An existing fee order must be resolved before starting a new checkout';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.checkout_captures c JOIN public.checkout_attempts source ON source.id=c.attempt_id
    WHERE source.participant_id=account_id
  ) THEN RAISE EXCEPTION 'A captured payment needs to be resolved before trying again'; END IF;
  hold := public.reserve_checkout_seats(account_id,event_slugs);
  SELECT array_agg(s.slug ORDER BY s.slug) INTO selections FROM jsonb_array_elements_text(hold->'events') s(slug);
  hold_until := (hold->>'expiresAt')::timestamptz;
  -- Enable only catalog-approved general-pass events, never by default.
  IF EXISTS (
    SELECT 1 FROM unnest(selections) chosen(slug)
    LEFT JOIN public.event_booking_rules r ON r.event_slug=chosen.slug
    WHERE r.general_checkout_enabled IS DISTINCT FROM true
  ) THEN RAISE EXCEPTION 'An event is not available for general-pass checkout'; END IF;
  SELECT * INTO a FROM public.checkout_attempts t WHERE t.participant_id=account_id
    AND t.expires_at>clock_timestamp() ORDER BY t.expires_at DESC LIMIT 1;
  IF FOUND THEN
    IF a.event_slugs IS DISTINCT FROM selections OR a.expires_at IS DISTINCT FROM hold_until THEN
      RAISE EXCEPTION 'The current checkout does not match the reservation';
    END IF;
  ELSE
    SELECT fee_amount INTO fee FROM public.settings WHERE id=1;
    IF fee IS NULL OR fee NOT BETWEEN 1 AND 21474836 THEN RAISE EXCEPTION 'Fee unavailable'; END IF;
    INSERT INTO public.checkout_attempts(participant_id,event_slugs,amount_paise,expires_at)
      VALUES(account_id,selections,fee*100,hold_until) RETURNING * INTO a;
  END IF;
  RETURN jsonb_build_object('attemptId',a.id,'events',a.event_slugs,'amountPaise',a.amount_paise,
    'expiresAt',a.expires_at,'orderId',a.gateway_order_id);
END;
$$;

CREATE FUNCTION public.bind_general_checkout_order(account_id uuid, attempt_id uuid, order_id text, quoted_paise integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.checkout_attempts%ROWTYPE; p public.participants%ROWTYPE;
BEGIN
  IF order_id IS NULL OR order_id !~ '^order_[A-Za-z0-9]{1,80}$' THEN RAISE EXCEPTION 'Invalid order ID'; END IF;
  SELECT * INTO p FROM public.participants WHERE user_id=account_id FOR UPDATE;
  IF NOT FOUND OR p.payment_status NOT IN ('pending','failed') OR p.razorpay_order_id IS NOT NULL THEN
    RAISE EXCEPTION 'Checkout is unavailable';
  END IF;
  SELECT * INTO a FROM public.checkout_attempts t WHERE t.id=attempt_id AND t.participant_id=account_id FOR UPDATE;
  IF NOT FOUND OR a.expires_at<=clock_timestamp() OR a.amount_paise IS DISTINCT FROM quoted_paise THEN
    RAISE EXCEPTION 'The checkout quote has expired or does not match';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.checkout_captures c JOIN public.checkout_attempts source ON source.id=c.attempt_id
    WHERE source.participant_id=account_id
  ) THEN RAISE EXCEPTION 'A captured payment needs to be resolved before trying again'; END IF;
  IF (SELECT array_agg(h.event_slug ORDER BY h.event_slug) FROM public.checkout_seat_holds h
      WHERE h.participant_id=account_id AND h.expires_at=a.expires_at) IS DISTINCT FROM a.event_slugs THEN
    RAISE EXCEPTION 'The checkout reservation is no longer available';
  END IF;
  -- Concurrent remote order creation never replaces an order already bound.
  -- Only the returned order can be exposed to the browser.
  IF a.gateway_order_id IS NOT NULL THEN RETURN a.gateway_order_id; END IF;
  UPDATE public.checkout_attempts t SET gateway_order_id=order_id WHERE t.id=a.id;
  RETURN order_id;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.finalize_general_checkout_capture(order_id text, gateway_payment_id text, paid_paise integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.checkout_attempts%ROWTYPE; p public.participants%ROWTYPE;
  prior public.checkout_captures%ROWTYPE; reason text; checked_at timestamptz;
BEGIN
  -- Only a server that verified the signed webhook or looked up a captured
  -- payment against its original gateway order can call this function.
  IF order_id IS NULL OR order_id !~ '^order_[A-Za-z0-9]{1,80}$'
    OR gateway_payment_id IS NULL OR gateway_payment_id !~ '^pay_[A-Za-z0-9]{1,80}$'
    OR paid_paise IS NULL OR paid_paise <= 0 THEN RAISE EXCEPTION 'Invalid capture'; END IF;
  SELECT * INTO a FROM public.checkout_attempts t WHERE t.gateway_order_id=order_id;
  IF NOT FOUND THEN RETURN 'unknown_order'; END IF;
  SELECT * INTO p FROM public.participants WHERE user_id=a.participant_id FOR UPDATE;
  SELECT * INTO prior FROM public.checkout_captures c WHERE c.payment_id=gateway_payment_id;
  IF FOUND THEN
    IF prior.attempt_id=a.id AND prior.amount_paise=paid_paise THEN RETURN prior.outcome; END IF;
    RETURN 'payment_conflict';
  END IF;
  IF a.amount_paise<>paid_paise THEN reason:='amount_mismatch';
  ELSIF p.payment_status NOT IN ('pending','failed') OR p.razorpay_order_id IS NOT NULL THEN reason:='participant_has_other_order';
  ELSIF EXISTS (
    SELECT 1 FROM public.checkout_captures c JOIN public.checkout_attempts source ON source.id=c.attempt_id
    WHERE source.participant_id=p.user_id
  ) THEN reason:='participant_has_other_capture';
  ELSE
    PERFORM r.event_slug FROM public.event_booking_rules r WHERE r.event_slug=ANY(a.event_slugs)
      ORDER BY r.event_slug FOR UPDATE;
    checked_at:=clock_timestamp();
    IF checked_at >= a.expires_at THEN reason:='expired_hold';
    ELSIF (SELECT array_agg(h.event_slug ORDER BY h.event_slug) FROM public.checkout_seat_holds h
           WHERE h.participant_id=p.user_id AND h.expires_at=a.expires_at) IS DISTINCT FROM a.event_slugs
      THEN reason:='reservation_changed';
    ELSIF EXISTS (
      SELECT 1 FROM unnest(a.event_slugs) chosen(slug)
      LEFT JOIN public.event_booking_rules r ON r.event_slug=chosen.slug
      WHERE r.event_slug IS NULL OR NOT r.enabled OR NOT r.general_checkout_enabled
      OR (r.close_at IS NOT NULL AND checked_at>=r.close_at)
      OR (SELECT count(*) FROM public.event_registrations e WHERE e.event_slug=chosen.slug)>=r.capacity
      OR EXISTS(SELECT 1 FROM public.event_registrations e WHERE e.user_id=p.user_id AND e.event_slug=chosen.slug)
    ) THEN reason:='availability_changed';
    END IF;
  END IF;
  IF reason IS NOT NULL THEN
    INSERT INTO public.checkout_captures(payment_id,attempt_id,amount_paise,outcome,detail)
      VALUES(gateway_payment_id,a.id,paid_paise,'needs_review',reason) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN 'payment_conflict'; END IF;
    -- Do not allocate a seat, overwrite a newer hold, mark the participant
    -- paid or initiate refunds on late/mismatched/duplicate captures.
    RETURN 'needs_review';
  END IF;
  INSERT INTO public.checkout_captures(payment_id,attempt_id,amount_paise,outcome,detail)
    VALUES(gateway_payment_id,a.id,paid_paise,'confirmed','matched_active_hold') ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 'payment_conflict'; END IF;
  INSERT INTO public.event_registrations(user_id,event_slug)
    SELECT p.user_id,chosen.slug FROM unnest(a.event_slugs) chosen(slug);
  UPDATE public.participants SET payment_status='paid', razorpay_order_id=order_id,
    razorpay_payment_id=gateway_payment_id, amount_paid=paid_paise/100,
    paid_at=checked_at, updated_at=checked_at WHERE user_id=p.user_id;
  RETURN 'confirmed';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.begin_general_checkout(uuid,text[]),
  public.bind_general_checkout_order(uuid,uuid,text,integer), public.finalize_general_checkout_capture(text,text,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_general_checkout(uuid,text[]),
  public.bind_general_checkout_order(uuid,uuid,text,integer), public.finalize_general_checkout_capture(text,text,integer)
  TO service_role;
