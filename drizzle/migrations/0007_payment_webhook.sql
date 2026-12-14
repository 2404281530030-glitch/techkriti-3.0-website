CREATE TABLE public.verified_payment_events (
  event_id text PRIMARY KEY,
  participant_id uuid NOT NULL REFERENCES public.participants(user_id),
  gateway_order_id text NOT NULL,
  gateway_payment_id text NOT NULL,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.verified_payment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.verified_payment_events FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE FUNCTION public.record_verified_gateway_payment(event_id text, order_id text, payment_id text, amount_paise integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.participants%ROWTYPE;
BEGIN
  IF event_id IS NULL OR event_id !~ '^[A-Za-z0-9_-]{1,120}$'
    OR order_id IS NULL OR order_id !~ '^order_[A-Za-z0-9]{1,80}$'
    OR payment_id IS NULL OR payment_id !~ '^pay_[A-Za-z0-9]{1,80}$'
    OR amount_paise IS NULL OR amount_paise <= 0 OR mod(amount_paise,100) <> 0
  THEN RAISE EXCEPTION 'Invalid gateway payment details'; END IF;
  SELECT * INTO p FROM public.participants WHERE razorpay_order_id=order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'unknown_order'; END IF;
  IF p.payment_status='paid' AND p.razorpay_payment_id IS DISTINCT FROM payment_id THEN
    RETURN 'payment_conflict';
  END IF;
  INSERT INTO public.verified_payment_events VALUES(event_id,p.user_id,order_id,payment_id,amount_paise)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 'duplicate'; END IF;
  UPDATE public.participants SET payment_status='paid', razorpay_payment_id=payment_id,
    amount_paid=amount_paise/100, paid_at=clock_timestamp(), updated_at=clock_timestamp()
    WHERE user_id=p.user_id AND payment_status <> 'paid';
  RETURN 'recorded';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.record_verified_gateway_payment(text,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_gateway_payment(text,text,text,integer) TO service_role;
