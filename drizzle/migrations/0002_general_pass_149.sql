-- Techkriti 3.0 confirmed general pass. Preserve existing orders and payments.
ALTER TABLE public.settings
  ALTER COLUMN fee_amount SET DEFAULT 149,
  ALTER COLUMN max_events SET DEFAULT 3;
--> statement-breakpoint
UPDATE public.settings
   SET fee_amount = 149, max_events = 3, updated_at = now()
 WHERE id = 1 AND (fee_amount IS DISTINCT FROM 149 OR max_events IS DISTINCT FROM 3);
