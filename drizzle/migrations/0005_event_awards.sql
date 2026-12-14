CREATE TABLE public.event_awards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_slug text NOT NULL CHECK (event_slug ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  rank integer NOT NULL CHECK (rank BETWEEN 1 AND 20),
  award_details text NOT NULL DEFAULT '' CHECK (length(trim(award_details)) <= 240),
  cash_inr integer NOT NULL DEFAULT 0 CHECK (cash_inr BETWEEN 0 AND 10000000),
  cash_exception boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_slug, rank),
  CHECK (length(trim(award_details)) > 0 OR cash_inr > 0),
  CHECK (cash_inr = 0 OR event_slug IN ('hackathon', 'tech-exhibition', 'startup-expo') OR cash_exception)
);
ALTER TABLE public.event_awards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_awards FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.event_awards TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.event_awards TO authenticated;
CREATE POLICY "published awards readable" ON public.event_awards FOR SELECT TO anon, authenticated
  USING (published_at IS NOT NULL AND published_at <= now());
CREATE POLICY "admins manage event awards" ON public.event_awards FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
