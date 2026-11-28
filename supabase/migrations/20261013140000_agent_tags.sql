-- JES-1112: Agents use the same project-owned tags as Skills.
ALTER TABLE public.agents ADD COLUMN tags text[] NOT NULL DEFAULT '{}';

CREATE TRIGGER normalize_agent_tags BEFORE INSERT OR UPDATE ON public.agents
FOR EACH ROW EXECUTE FUNCTION public.normalize_resource_tags_on_write();

ALTER TABLE public.agents ADD CONSTRAINT agents_tags_normalized
CHECK (tags = public.normalize_resource_tags(tags));
