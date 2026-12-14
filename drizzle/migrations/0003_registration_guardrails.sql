-- New sign-ups are participants. Existing admins are preserved; new admin
-- roles must be granted deliberately through an authorized database operation.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.participants (user_id, email, full_name)
  VALUES (NEW.id, COALESCE(NEW.email,''), COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''));
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'user');
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.check_can_join(_user uuid, _event text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s record; cnt int; paid text;
BEGIN
  SELECT * INTO s FROM public.settings WHERE id = 1;
  IF NOT s.registrations_open THEN RAISE EXCEPTION 'Registrations are closed'; END IF;
  -- Serialize pass claims for the same participant across concurrent requests.
  SELECT payment_status INTO paid FROM public.participants WHERE user_id = _user FOR UPDATE;
  IF paid IS DISTINCT FROM 'paid' THEN RAISE EXCEPTION 'Registration fee not paid yet'; END IF;
  IF EXISTS (SELECT 1 FROM public.event_registrations WHERE user_id = _user AND event_slug = _event) THEN
    RAISE EXCEPTION 'Already registered for this event'; END IF;
  SELECT count(*) INTO cnt FROM public.event_registrations WHERE user_id = _user;
  IF cnt >= s.max_events THEN RAISE EXCEPTION 'You can join at most % events', s.max_events; END IF;
END $$;
--> statement-breakpoint
-- Internal guard: only the database-owner functions should call it.
REVOKE EXECUTE ON FUNCTION public.check_can_join(uuid, text) FROM PUBLIC, anon, authenticated;
