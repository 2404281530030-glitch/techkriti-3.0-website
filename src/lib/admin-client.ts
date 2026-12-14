import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

const review = import.meta.env['VITE_TECHKRITI_REVIEW_ONLY'] === 'true';

// Organiser sessions are deliberately isolated from participant sign-in.
export const adminClient = createClient<Database>(
  review ? 'https://techkriti-review.invalid' : import.meta.env['VITE_SUPABASE_URL'],
  review ? 'sb_publishable_review_unconfigured' : import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'],
  { auth: { storageKey: 'techkriti-organiser-session' } },
);