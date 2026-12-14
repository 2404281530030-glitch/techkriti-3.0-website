CREATE TABLE public.academic_staff (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
);
CREATE TABLE public.academic_scope (
  staff_id uuid REFERENCES public.academic_staff(user_id) ON DELETE CASCADE,
  participant_id uuid REFERENCES public.participants(user_id) ON DELETE CASCADE,
  PRIMARY KEY (staff_id, participant_id)
);
CREATE TABLE public.coordinator_staff (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.coordinator_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  opens_at timestamptz NOT NULL,
  closes_at timestamptz NOT NULL,
  CHECK (opens_at < closes_at)
);
CREATE TABLE public.coordinator_assignments (
  session_id uuid REFERENCES public.coordinator_sessions(id) ON DELETE CASCADE,
  coordinator_id uuid REFERENCES public.coordinator_staff(user_id) ON DELETE CASCADE,
  PRIMARY KEY (session_id, coordinator_id)
);
CREATE TABLE public.coordinator_attendance (
  session_id uuid NOT NULL,
  coordinator_id uuid NOT NULL,
  checked_in_at timestamptz NOT NULL DEFAULT now(),
  checked_out_at timestamptz,
  PRIMARY KEY (session_id, coordinator_id),
  FOREIGN KEY (session_id, coordinator_id) REFERENCES public.coordinator_assignments ON DELETE CASCADE,
  CHECK (checked_out_at IS NULL OR checked_out_at >= checked_in_at)
);
ALTER TABLE public.academic_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_scope ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coordinator_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coordinator_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coordinator_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coordinator_attendance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.academic_staff, public.academic_scope, public.coordinator_staff, public.coordinator_sessions, public.coordinator_assignments, public.coordinator_attendance FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE FUNCTION public.my_academic_scope()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE actor uuid := auth.uid(); payload jsonb;
BEGIN
  IF actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.academic_staff WHERE user_id=actor) THEN
    RAISE EXCEPTION 'Academic access required';
  END IF;
  SELECT coalesce(jsonb_agg(item ORDER BY code), '[]'::jsonb) INTO payload
  FROM (
    SELECT p.participant_code AS code, jsonb_build_object(
      'code',p.participant_code,'college',p.college,'branch',p.branch,'year',p.year
    ) AS item
    FROM public.academic_scope s JOIN public.participants p ON p.user_id=s.participant_id
    WHERE s.staff_id=actor
  ) AS scoped;
  RETURN payload;
END;
$$;
CREATE FUNCTION public.my_coordinator_sessions()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE actor uuid := auth.uid(); payload jsonb;
BEGIN
  IF actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.coordinator_staff WHERE user_id=actor AND active) THEN
    RAISE EXCEPTION 'Coordinator access required';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id, 'title',s.title,'opensAt',s.opens_at,'closesAt',s.closes_at,
    'checkedInAt',a.checked_in_at,'checkedOutAt',a.checked_out_at,'open',now() >= s.opens_at AND now() < s.closes_at) ORDER BY s.opens_at), '[]'::jsonb)
    INTO payload FROM public.coordinator_assignments x JOIN public.coordinator_sessions s ON s.id=x.session_id
    LEFT JOIN public.coordinator_attendance a ON a.session_id=x.session_id AND a.coordinator_id=x.coordinator_id
    WHERE x.coordinator_id=actor;
  RETURN payload;
END;
$$;
CREATE FUNCTION public.mark_my_coordinator_attendance(session uuid, action text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE actor uuid := auth.uid(); now_at timestamptz := clock_timestamp();
BEGIN
  IF actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.coordinator_assignments x JOIN public.coordinator_sessions s ON s.id=x.session_id
    WHERE x.session_id=session AND x.coordinator_id=actor
      AND EXISTS (SELECT 1 FROM public.coordinator_staff WHERE user_id=actor AND active) AND now_at >= s.opens_at AND now_at < s.closes_at
  ) THEN RAISE EXCEPTION 'No assigned open attendance session'; END IF;
  IF action='in' THEN
    INSERT INTO public.coordinator_attendance(session_id,coordinator_id,checked_in_at)
      VALUES(session, actor, now_at) ON CONFLICT DO NOTHING;
  ELSIF action='out' THEN
    UPDATE public.coordinator_attendance SET checked_out_at=now_at
      WHERE session_id=session AND coordinator_id=actor AND checked_out_at IS NULL;
  ELSE RAISE EXCEPTION 'Unknown attendance action';
  END IF;
  RETURN FOUND;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.set_staff_access(person_code text, role_name text, allow_access boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE person uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  IF allow_access IS NULL THEN RAISE EXCEPTION 'Access decision required'; END IF;
  SELECT user_id INTO person FROM public.participants WHERE participant_code=upper(trim(person_code));
  IF NOT FOUND THEN RAISE EXCEPTION 'Sign-up account not found'; END IF;
  IF role_name='gate' THEN
    IF allow_access THEN INSERT INTO public.gate_staff(user_id) VALUES (person) ON CONFLICT DO NOTHING;
    ELSE DELETE FROM public.gate_staff WHERE user_id=person; END IF;
  ELSIF role_name='academic' THEN
    IF allow_access THEN INSERT INTO public.academic_staff(user_id) VALUES (person) ON CONFLICT DO NOTHING;
    ELSE DELETE FROM public.academic_staff WHERE user_id=person; END IF;
  ELSIF role_name='coordinator' THEN
    INSERT INTO public.coordinator_staff(user_id,active) VALUES (person, allow_access)
      ON CONFLICT (user_id) DO UPDATE SET active=excluded.active;
  ELSE RAISE EXCEPTION 'Unknown staff role';
  END IF;
END;
$$;
CREATE FUNCTION public.set_academic_scope(staff_code text, record_code text, allow_access boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE member uuid; subject_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  IF allow_access IS NULL THEN RAISE EXCEPTION 'Access decision required'; END IF;
  SELECT p.user_id INTO member FROM public.participants p JOIN public.academic_staff a ON a.user_id=p.user_id
    WHERE p.participant_code=upper(trim(staff_code));
  SELECT p.user_id INTO subject_id FROM public.participants p WHERE p.participant_code=upper(trim(record_code));
  IF member IS NULL OR subject_id IS NULL THEN RAISE EXCEPTION 'Academic account or participant not found'; END IF;
  IF allow_access THEN INSERT INTO public.academic_scope VALUES(member,subject_id) ON CONFLICT DO NOTHING;
  ELSE DELETE FROM public.academic_scope WHERE staff_id=member AND participant_id=subject_id; END IF;
END;
$$;
CREATE FUNCTION public.create_coordinator_session(title text, opens_at timestamptz, closes_at timestamptz, person_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE actor uuid; new_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  SELECT p.user_id INTO actor FROM public.participants p JOIN public.coordinator_staff c ON c.user_id=p.user_id AND c.active
    WHERE p.participant_code=upper(trim(person_code));
  IF actor IS NULL THEN RAISE EXCEPTION 'Coordinator account not found'; END IF;
  INSERT INTO public.coordinator_sessions(title,opens_at,closes_at) VALUES(trim(title),opens_at,closes_at) RETURNING id INTO new_id;
  INSERT INTO public.coordinator_assignments VALUES(new_id,actor);
  RETURN new_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.my_academic_scope(), public.my_coordinator_sessions(), public.mark_my_coordinator_attendance(uuid,text), public.set_staff_access(text,text,boolean), public.set_academic_scope(text,text,boolean), public.create_coordinator_session(text,timestamptz,timestamptz,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_academic_scope(), public.my_coordinator_sessions(), public.mark_my_coordinator_attendance(uuid,text), public.set_staff_access(text,text,boolean), public.set_academic_scope(text,text,boolean), public.create_coordinator_session(text,timestamptz,timestamptz,text) TO authenticated;
