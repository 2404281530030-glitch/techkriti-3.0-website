-- Use an expiring, opaque, single-use entry token; keep participant details off the QR.
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS gate_open boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE TABLE public.gate_staff (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gate_tokens (
  participant_id uuid PRIMARY KEY REFERENCES public.participants(user_id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE TABLE public.gate_admissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id uuid NOT NULL UNIQUE REFERENCES public.participants(user_id) ON DELETE CASCADE,
  admitted_at timestamptz NOT NULL DEFAULT now(),
  admitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  card_issued_at timestamptz,
  card_issued_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
ALTER TABLE public.gate_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gate_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gate_admissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gate_staff, public.gate_tokens, public.gate_admissions FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE FUNCTION public.can_operate_gate()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.has_role(auth.uid(), 'admin')
    OR EXISTS (SELECT 1 FROM public.gate_staff WHERE user_id = auth.uid())
  );
$$;
REVOKE EXECUTE ON FUNCTION public.can_operate_gate() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_operate_gate() TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.issue_my_gate_token()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE actor uuid := auth.uid(); raw text; deadline timestamptz;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT COALESCE((SELECT gate_open FROM public.settings WHERE id = 1), false) THEN
    RAISE EXCEPTION 'Gate entry is not open';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.participants WHERE user_id = actor AND payment_status = 'paid') THEN
    RAISE EXCEPTION 'A confirmed payment is required';
  END IF;
  IF EXISTS (SELECT 1 FROM public.gate_admissions WHERE participant_id = actor) THEN
    RAISE EXCEPTION 'Entry is already recorded';
  END IF;
  raw := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  deadline := now() + interval '5 minutes';
  INSERT INTO public.gate_tokens AS g (participant_id, token_hash, expires_at)
    VALUES (actor, sha256(convert_to(raw, 'UTF8')), deadline)
    ON CONFLICT (participant_id) DO UPDATE
    SET token_hash = excluded.token_hash, expires_at = excluded.expires_at
    WHERE g.used_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry is already recorded'; END IF;
  RETURN jsonb_build_object('token', raw, 'expiresAt', deadline);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.issue_my_gate_token() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_my_gate_token() TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.admit_gate_token(token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE token_row public.gate_tokens%ROWTYPE; admitted public.gate_admissions%ROWTYPE;
        p public.participants%ROWTYPE;
BEGIN
  IF NOT public.can_operate_gate() THEN RAISE EXCEPTION 'Gate access required'; END IF;
  IF NOT COALESCE((SELECT gate_open FROM public.settings WHERE id = 1), false) THEN
    RAISE EXCEPTION 'Gate entry is not open';
  END IF;
  IF token IS NULL OR token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid entry code'; END IF;
  SELECT * INTO token_row FROM public.gate_tokens
    WHERE token_hash = sha256(convert_to(token, 'UTF8')) FOR UPDATE;
  IF NOT FOUND OR token_row.expires_at <= now() THEN RAISE EXCEPTION 'Invalid or expired entry code'; END IF;
  IF token_row.used_at IS NOT NULL THEN RAISE EXCEPTION 'Entry code already used'; END IF;
  SELECT * INTO p FROM public.participants
    WHERE user_id = token_row.participant_id AND payment_status = 'paid';
  IF NOT FOUND THEN RAISE EXCEPTION 'No confirmed payment found'; END IF;
  INSERT INTO public.gate_admissions (participant_id, admitted_by)
    VALUES (p.user_id, auth.uid())
    ON CONFLICT (participant_id) DO NOTHING RETURNING * INTO admitted;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry already recorded for this participant'; END IF;
  UPDATE public.gate_tokens SET used_at = now() WHERE participant_id = p.user_id;
  RETURN jsonb_build_object('admissionId', admitted.id, 'participantCode', p.participant_code, 'name', p.full_name);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admit_gate_token(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admit_gate_token(text) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.record_gate_card(admission_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_operate_gate() THEN RAISE EXCEPTION 'Gate access required'; END IF;
  UPDATE public.gate_admissions SET card_issued_at = now(), card_issued_by = auth.uid()
    WHERE id = admission_id AND card_issued_at IS NULL;
  RETURN FOUND;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.record_gate_card(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_gate_card(uuid) TO authenticated;
