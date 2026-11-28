-- JES-1011: tags belong to each project-scoped Skill or Tool.
CREATE FUNCTION public.normalize_resource_tags(raw_tags text[]) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(array_agg(tag ORDER BY tag), '{}'::text[])
  FROM (
    SELECT DISTINCT lower(btrim(value, E' \t\n\r\f')) AS tag
    FROM unnest(coalesce(raw_tags, '{}'::text[])) AS raw(value)
    WHERE value IS NOT NULL AND btrim(value, E' \t\n\r\f') <> ''
  ) normalized;
$$;

ALTER TABLE public.skills ADD COLUMN tags text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.tools ADD COLUMN tags text[] NOT NULL DEFAULT '{}';

CREATE FUNCTION public.normalize_resource_tags_on_write() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.tags := public.normalize_resource_tags(NEW.tags);
  RETURN NEW;
END;
$$;

CREATE TRIGGER normalize_skill_tags BEFORE INSERT OR UPDATE ON public.skills
FOR EACH ROW EXECUTE FUNCTION public.normalize_resource_tags_on_write();
CREATE TRIGGER normalize_tool_tags BEFORE INSERT OR UPDATE ON public.tools
FOR EACH ROW EXECUTE FUNCTION public.normalize_resource_tags_on_write();

ALTER TABLE public.skills ADD CONSTRAINT skills_tags_normalized
CHECK (tags = public.normalize_resource_tags(tags));
ALTER TABLE public.tools ADD CONSTRAINT tools_tags_normalized
CHECK (tags = public.normalize_resource_tags(tags));
