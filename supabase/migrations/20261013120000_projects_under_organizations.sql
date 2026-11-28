-- JES-1106: convert the hierarchy in place. Explicitly open a transaction for
-- table locks and atomic conversion; do not rely on the migration runner.
-- Retain project IDs and every project-scoped resource/reference.
BEGIN;

LOCK TABLE public.organizations, public.workspaces, public.projects,
  public.activity_log IN ACCESS EXCLUSIVE MODE;

ALTER TABLE public.projects ADD COLUMN organization_id uuid;
-- Backfilling a parent must not change the project's saved modification time.
ALTER TABLE public.projects DISABLE TRIGGER update_projects_updated_at;
UPDATE public.projects project_row
SET organization_id = workspace_row.organization_id
FROM public.workspaces workspace_row
WHERE workspace_row.id = project_row.workspace_id;
ALTER TABLE public.projects ENABLE TRIGGER update_projects_updated_at;

-- Fail rather than silently drop any project with an unresolvable parent.
ALTER TABLE public.projects ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE public.projects ADD CONSTRAINT projects_organization_id_fkey
  FOREIGN KEY (organization_id) REFERENCES public.organizations(id);
CREATE INDEX projects_organization_idx ON public.projects (organization_id, name);

-- Preserve the same owner boundary using the new direct parent. CREATE OR
-- REPLACE retains the existing function ownership and execution grants.
CREATE OR REPLACE FUNCTION public.current_user_owns_project(target_project_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.projects project_row
    JOIN public.organizations organization_row
      ON organization_row.id = project_row.organization_id
    WHERE project_row.id = target_project_id
      AND organization_row.owner_user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_owns_agent(target_agent_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.agents agent_row
    JOIN public.projects project_row ON project_row.id = agent_row.project_id
    JOIN public.organizations organization_row
      ON organization_row.id = project_row.organization_id
    WHERE agent_row.id = target_agent_id
      AND organization_row.owner_user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_owns_agent_file(target_file_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.agent_files agent_file_row
    JOIN public.agents agent_row ON agent_row.id = agent_file_row.agent_id
    JOIN public.projects project_row ON project_row.id = agent_row.project_id
    JOIN public.organizations organization_row
      ON organization_row.id = project_row.organization_id
    WHERE agent_file_row.id = target_file_id
      AND organization_row.owner_user_id = auth.uid()
  );
$$;

ALTER POLICY projects_owner_access ON public.projects
  USING (public.current_user_owns_organization(organization_id))
  WITH CHECK (public.current_user_owns_organization(organization_id));

-- Keep historical activity visible to the same organization owner and retain
-- its original entity metadata. Do not delete audit records with the old tier.
UPDATE public.activity_log activity
SET entity_type = 'organization', entity_id = workspace_row.organization_id,
    summary_json = activity.summary_json || jsonb_build_object(
      'former_workspace', jsonb_build_object(
        'id', workspace_row.id, 'name', workspace_row.name,
        'description', workspace_row.description))
FROM public.workspaces workspace_row
WHERE activity.entity_type = 'workspace' AND activity.entity_id = workspace_row.id;

ALTER POLICY activity_log_owner_select ON public.activity_log USING (
  actor_id = auth.uid()::text
  OR (project_id IS NOT NULL AND public.current_user_owns_project(project_id))
  OR (entity_type = 'organization' AND entity_id IS NOT NULL
      AND public.current_user_owns_organization(entity_id))
);
ALTER POLICY activity_log_owner_insert ON public.activity_log WITH CHECK (
  actor_id = auth.uid()::text
  OR (project_id IS NOT NULL AND public.current_user_owns_project(project_id))
  OR (entity_type = 'organization' AND entity_id IS NOT NULL
      AND public.current_user_owns_organization(entity_id))
);

ALTER TABLE public.projects DROP COLUMN workspace_id;
DROP FUNCTION public.current_user_owns_workspace(uuid);
-- No CASCADE: unexpected dependents must stop the conversion for review.
DROP TABLE public.workspaces;

COMMIT;
