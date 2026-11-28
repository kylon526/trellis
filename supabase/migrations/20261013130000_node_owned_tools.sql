BEGIN;

-- Keep the source library intact, including unused Tools, for recovery/export.
-- Coordinate the snapshot with both graph writes and library edits/deletions.
LOCK TABLE public.skills, public.tools IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE unresolved bigint;
BEGIN
  SELECT count(*) INTO unresolved
  FROM public.skills s
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.orchestration->'nodes', '[]'::jsonb)) n
  LEFT JOIN public.tools t ON t.project_id = s.project_id AND t.id::text = n->'data'->>'toolId'
  WHERE n->>'type' = 'tool' AND NULLIF(n->'data'->'tool', 'null'::jsonb) IS NULL AND t.id IS NULL;
  IF unresolved > 0 THEN
    RAISE EXCEPTION '% Tool node references cannot be resolved in their project. Repair them before conversion; no records were changed.', unresolved;
  END IF;
END;
$$;

UPDATE public.skills s SET
  orchestration = jsonb_set(s.orchestration, '{nodes}', (
    SELECT jsonb_agg(CASE WHEN n->>'type' = 'tool' THEN
      jsonb_set(n, '{data}', ((n->'data') - 'toolId') || jsonb_build_object('tool',
        COALESCE(NULLIF(n->'data'->'tool', 'null'::jsonb), jsonb_build_object(
          'name', t.name, 'description', COALESCE(t.description, ''),
          'prompt_template', COALESCE(t.prompt_template, ''),
          'input_schema', COALESCE(t.input_schema, '{}'::jsonb),
          'output_schema', COALESCE(t.output_schema, '{}'::jsonb)
        ))))
      ELSE n END ORDER BY ordinal)
    FROM jsonb_array_elements(s.orchestration->'nodes') WITH ORDINALITY AS nodes(n, ordinal)
    LEFT JOIN public.tools t ON t.project_id = s.project_id AND t.id::text = n->'data'->>'toolId'
  )),
  compiled_manifest = NULL
WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(s.orchestration->'nodes', '[]'::jsonb)) n
  WHERE n->>'type' = 'tool');

DO $$
DECLARE retained bigint;
BEGIN
  SELECT count(*) INTO retained FROM public.tools;
  RAISE NOTICE 'Copied Tool definitions into Skill nodes. All % library Tools are retained for recovery, including unreferenced Tools.', retained;
END;
$$;

COMMIT;
