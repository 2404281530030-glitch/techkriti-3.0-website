CREATE TABLE public.festival_elections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 120),
  opens_at timestamptz NOT NULL,
  closes_at timestamptz NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  publish_results boolean NOT NULL DEFAULT false,
  CHECK(opens_at < closes_at)
);
CREATE TABLE public.festival_election_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id uuid NOT NULL REFERENCES public.festival_elections ON DELETE CASCADE,
  label text NOT NULL CHECK(length(trim(label)) BETWEEN 1 AND 80),
  UNIQUE(election_id,label),
  UNIQUE(election_id,id)
);
CREATE TABLE public.festival_election_eligibility (
  election_id uuid NOT NULL REFERENCES public.festival_elections ON DELETE CASCADE,
  participant_id uuid NOT NULL REFERENCES public.participants(user_id) ON DELETE CASCADE,
  enrollment_hash bytea NOT NULL,
  PRIMARY KEY(election_id,participant_id),
  UNIQUE(election_id,enrollment_hash)
);
CREATE TABLE public.festival_votes (
  election_id uuid NOT NULL,
  participant_id uuid NOT NULL,
  option_id uuid NOT NULL,
  cast_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(election_id,participant_id),
  FOREIGN KEY(election_id,participant_id) REFERENCES public.festival_election_eligibility,
  FOREIGN KEY(election_id,option_id) REFERENCES public.festival_election_options(election_id,id)
);
ALTER TABLE public.festival_elections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_election_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_election_eligibility ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festival_votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.festival_elections, public.festival_election_options, public.festival_election_eligibility, public.festival_votes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.festival_elections, public.festival_election_options TO authenticated;
CREATE POLICY elections_admin ON public.festival_elections TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY election_options_admin ON public.festival_election_options TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
--> statement-breakpoint
CREATE FUNCTION public.enroll_festival_voter(election uuid, participant_code text, enrollment_code text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE person uuid; key_hash bytea; e public.festival_elections%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  SELECT * INTO e FROM public.festival_elections WHERE id=election FOR UPDATE;
  IF NOT FOUND OR now() >= e.opens_at THEN RAISE EXCEPTION 'Roster edits close when voting opens'; END IF;
  IF enrollment_code IS NULL OR upper(trim(enrollment_code)) !~ '^[A-Z0-9_-]{3,40}$' THEN RAISE EXCEPTION 'Invalid enrollment ID'; END IF;
  SELECT p.user_id INTO person FROM public.participants p WHERE p.participant_code=upper(trim(enroll_festival_voter.participant_code));
  IF person IS NULL THEN RAISE EXCEPTION 'Participant not found'; END IF;
  key_hash := sha256(convert_to(election::text || ':' || upper(trim(enrollment_code)), 'UTF8'));
  INSERT INTO public.festival_election_eligibility VALUES(election,person,key_hash)
    ON CONFLICT (election_id,participant_id) DO UPDATE SET enrollment_hash=excluded.enrollment_hash;
END;
$$;
CREATE FUNCTION public.cast_festival_vote(election uuid, selection uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE actor uuid := auth.uid(); e public.festival_elections%ROWTYPE;
BEGIN
  IF actor IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id=actor AND email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'A verified email is required';
  END IF;
  SELECT * INTO e FROM public.festival_elections WHERE id=election FOR SHARE;
  IF NOT FOUND OR NOT e.enabled OR now() < e.opens_at OR now() >= e.closes_at THEN
    RAISE EXCEPTION 'Voting is closed';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.festival_election_eligibility WHERE election_id=election AND participant_id=actor) THEN
    RAISE EXCEPTION 'No eligible enrollment';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.festival_election_options WHERE election_id=election AND id=selection) THEN
    RAISE EXCEPTION 'Invalid choice';
  END IF;
  INSERT INTO public.festival_votes(election_id,participant_id,option_id) VALUES(election,actor,selection)
    ON CONFLICT DO NOTHING;
  RETURN FOUND;
END;
$$;
CREATE FUNCTION public.get_festival_ballots()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id',e.id,'title',e.title,'closesAt',e.closes_at,
    'open',e.enabled AND now() >= e.opens_at AND now() < e.closes_at,
    'eligible',EXISTS(SELECT 1 FROM public.festival_election_eligibility WHERE election_id=e.id AND participant_id=auth.uid()),
    'voted',EXISTS(SELECT 1 FROM public.festival_votes WHERE election_id=e.id AND participant_id=auth.uid()),
    'results',e.publish_results AND now() >= e.closes_at,
    'options',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',o.id,'label',o.label,
      'votes',CASE WHEN e.publish_results AND now() >= e.closes_at THEN (SELECT count(*) FROM public.festival_votes v WHERE v.election_id=e.id AND v.option_id=o.id) ELSE NULL END)
      ORDER BY o.label) FROM public.festival_election_options o WHERE o.election_id=e.id),'[]'::jsonb)
  ) ORDER BY e.opens_at DESC),'[]'::jsonb)
  FROM public.festival_elections e
  WHERE (e.enabled AND now() >= e.opens_at AND now() < e.closes_at) OR (e.publish_results AND now() >= e.closes_at);
$$;
REVOKE EXECUTE ON FUNCTION public.enroll_festival_voter(uuid,text,text), public.cast_festival_vote(uuid,uuid), public.get_festival_ballots() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enroll_festival_voter(uuid,text,text), public.cast_festival_vote(uuid,uuid), public.get_festival_ballots() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_festival_ballots() TO anon;
--> statement-breakpoint
CREATE FUNCTION public.lock_ballot_choices() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE starts timestamptz;
BEGIN
  IF TG_OP='UPDATE' AND OLD.election_id IS DISTINCT FROM NEW.election_id THEN
    RAISE EXCEPTION 'An option cannot move between elections';
  END IF;
  SELECT opens_at INTO starts FROM public.festival_elections WHERE id=NEW.election_id FOR UPDATE;
  IF now() >= starts THEN RAISE EXCEPTION 'Ballot choices are locked after voting starts'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER lock_ballot_choices BEFORE INSERT OR UPDATE ON public.festival_election_options
  FOR EACH ROW EXECUTE FUNCTION public.lock_ballot_choices();

CREATE FUNCTION public.lock_election_schedule() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF now() >= OLD.opens_at AND (OLD.opens_at IS DISTINCT FROM NEW.opens_at OR OLD.closes_at IS DISTINCT FROM NEW.closes_at
     OR OLD.title IS DISTINCT FROM NEW.title) THEN RAISE EXCEPTION 'An opened ballot title and schedule cannot be edited'; END IF;
  IF NEW.publish_results AND now() < NEW.closes_at THEN RAISE EXCEPTION 'Results can only be published after closing'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER lock_election_schedule BEFORE UPDATE ON public.festival_elections
  FOR EACH ROW EXECUTE FUNCTION public.lock_election_schedule();
