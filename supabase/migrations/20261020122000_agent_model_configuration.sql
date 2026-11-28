ALTER TABLE public.agents ADD COLUMN model jsonb;
ALTER TABLE public.agents ADD CONSTRAINT agents_model_object CHECK (model IS NULL OR jsonb_typeof(model) = 'object');
-- NULL retains the existing fast/reasoning defaults. Explicit choices are resolved
-- into release snapshots rather than following future registry changes.
