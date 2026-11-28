-- Reverse indexes support retained release consumers without scanning manifests.
CREATE INDEX app_release_agents_consumer ON public.app_release_agents(project_id,agent_release_id);
CREATE INDEX app_release_skills_consumer ON public.app_release_skills(project_id,skill_release_id);
CREATE INDEX app_release_connections_consumer ON public.app_release_connections(project_id,connection_id);
