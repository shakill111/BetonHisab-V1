-- Phase 3 D-04: persist worker age category and earned-leave policy provenance.
-- Additive only: preserves existing leave policy rows and their existing values.
-- NULL custom flags intentionally preserve legacy rows whose historical custom/default
-- status was never recorded.

ALTER TABLE public.leave_policy_settings
  ADD COLUMN IF NOT EXISTS worker_age_category text NOT NULL DEFAULT 'adult',
  ADD COLUMN IF NOT EXISTS earned_leave_divisor_is_custom boolean,
  ADD COLUMN IF NOT EXISTS earned_leave_max_cap_is_custom boolean;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.leave_policy_settings'::regclass
      AND conname = 'leave_policy_settings_worker_age_category_check'
  ) THEN
    ALTER TABLE public.leave_policy_settings
      ADD CONSTRAINT leave_policy_settings_worker_age_category_check
      CHECK (worker_age_category IN ('adult', 'adolescent'));
  END IF;
END
$$;

COMMENT ON COLUMN public.leave_policy_settings.worker_age_category IS
  'Explicit worker age category for statutory leave rules; not inferred from date of birth.';
COMMENT ON COLUMN public.leave_policy_settings.earned_leave_divisor_is_custom IS
  'NULL preserves legacy policy state; TRUE means the user explicitly configured a custom divisor; FALSE follows statutory defaults.';
COMMENT ON COLUMN public.leave_policy_settings.earned_leave_max_cap_is_custom IS
  'NULL preserves legacy policy state; TRUE means the user explicitly configured a custom cap; FALSE follows statutory defaults.';
