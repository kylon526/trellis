"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/src/infrastructure/supabase/client";
import { getProjectIdFromPath } from "../navigation";
import type {
  Organization,
  Project,
} from "@/src/features/platform/types";

type HierarchySelection = {
  organization: Organization | null;
  project: Project | null;
};

type HierarchySnapshot = {
  organizations: Organization[];
  projects: Project[];
};

type HierarchyPreference = {
  organizationId?: string | null;
  projectId?: string | null;
};

interface ProjectContextType {
  currentOrganization: Organization | null;
  organizations: Organization[];
  currentProject: Project | null;
  projects: Project[];
  setCurrentOrganization: (organization: Organization) => void;
  setCurrentProject: (project: Project) => void;
  isLoading: boolean;
  refreshHierarchy: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  createOrganization: (
    name: string,
    description?: string
  ) => Promise<Organization>;
  updateOrganization: (
    id: string,
    name: string,
    description?: string
  ) => Promise<void>;
  deleteOrganization: (id: string) => Promise<void>;
  createProject: (
    name: string,
    organizationId?: string,
    description?: string
  ) => Promise<Project>;
  updateProject: (
    id: string,
    name: string,
    description?: string
  ) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

const ORGANIZATION_STORAGE_KEY = "selectedOrganizationId";
const PROJECT_STORAGE_KEY = "selectedProjectId";

const resolveStoredPreference = (): HierarchyPreference => ({
  organizationId: localStorage.getItem(ORGANIZATION_STORAGE_KEY),
  projectId: localStorage.getItem(PROJECT_STORAGE_KEY),
});

const resolvePathPreference = (
  pathname: string | null | undefined
): HierarchyPreference | null => {
  if (!pathname) return null;

  const projectId = getProjectIdFromPath(pathname);
  if (projectId) {
    return {
      organizationId: null,
      projectId,
    };
  }

  return null;
};

const isHierarchyRoutePath = (pathname: string | null | undefined) => {
  if (!pathname) return false;

  return pathname === "/" || getProjectIdFromPath(pathname) !== null;
};

const isAuthRoutePath = (pathname: string | null | undefined) => {
  if (!pathname) return false;

  return pathname.startsWith("/login");
};

const areOrganizationsEqual = (
  current: Organization[],
  next: Organization[]
) => {
  if (current.length !== next.length) return false;

  return current.every((organization, index) => {
    const nextOrganization = next[index];

    return (
      organization.id === nextOrganization.id &&
      organization.name === nextOrganization.name &&
      (organization.description || "") ===
        (nextOrganization.description || "") &&
      (organization.created_at || "") === (nextOrganization.created_at || "")
    );
  });
};

const areProjectsEqual = (current: Project[], next: Project[]) => {
  if (current.length !== next.length) return false;

  return current.every((project, index) => {
    const nextProject = next[index];

    return (
      project.id === nextProject.id &&
      project.organization_id === nextProject.organization_id &&
      project.name === nextProject.name &&
      (project.description || "") === (nextProject.description || "") &&
      (project.created_at || "") === (nextProject.created_at || "")
    );
  });
};

const mergePreference = (
  base: HierarchyPreference,
  override: HierarchyPreference | null
): HierarchyPreference => {
  if (!override) return base;

  return {
    organizationId:
      override.organizationId !== undefined
        ? override.organizationId
        : base.organizationId,
    projectId:
      override.projectId !== undefined ? override.projectId : base.projectId,
  };
};

const resolveEntity = <T extends { id: string }>(
  items: T[],
  ...candidateIds: Array<string | null | undefined>
): T | null => {
  for (const candidateId of candidateIds) {
    if (!candidateId) continue;
    const match = items.find((item) => item.id === candidateId);
    if (match) return match;
  }

  return items[0] || null;
};

const isAbortLikeError = (error: unknown): boolean => {
  if (error instanceof DOMException) {
    return error.name === "AbortError";
  }

  if (error instanceof Error) {
    return error.name === "AbortError";
  }

  return false;
};

const isTransientHierarchyFetchError = (error: unknown): boolean => {
  if (isAbortLikeError(error)) {
    return true;
  }

  const message =
    error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const normalizedMessage = message.toLowerCase();

  return (
    normalizedMessage.includes("failed to fetch") ||
    normalizedMessage.includes("load failed")
  );
};

const resolveHierarchySelection = (
  organizations: Organization[],
  projects: Project[],
  preference: HierarchyPreference
): HierarchySelection => {
  const organization = resolveEntity(
    organizations,
    preference.organizationId,
    projects.find((project) => project.id === preference.projectId)?.organization_id
  );
  const organizationProjects = organization
    ? projects.filter((project) => project.organization_id === organization.id)
    : [];
  const project = resolveEntity(organizationProjects, preference.projectId);
  return { organization, project };
};

const persistSelection = (selection: HierarchySelection) => {
  if (selection.organization?.id) {
    localStorage.setItem(ORGANIZATION_STORAGE_KEY, selection.organization.id);
  } else {
    localStorage.removeItem(ORGANIZATION_STORAGE_KEY);
  }

  if (selection.project?.id) {
    localStorage.setItem(PROJECT_STORAGE_KEY, selection.project.id);
  } else {
    localStorage.removeItem(PROJECT_STORAGE_KEY);
  }
};

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const [supabase] = useState(() => createClient());
  const pathname = usePathname();
  const isAuthRoute = isAuthRoutePath(pathname);
  const router = useRouter();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [currentOrganization, setCurrentOrganizationState] =
    useState<Organization | null>(null);
  const [currentProject, setCurrentProjectState] = useState<Project | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(true);
  const currentUserIdRef = useRef<string | null>(null);
  const organizationsRef = useRef<Organization[]>([]);
  const projectsRef = useRef<Project[]>([]);
  const pathnameRef = useRef(pathname);
  // Track resolved URLs and explicit selector choices while browsing a route.
  const selectionPathRef = useRef<string | null>(null);
  const explicitSelectionRef = useRef<{
    pathname: string | null;
    preference: HierarchyPreference;
  } | null>(null);
  const lastRevalidationPathRef = useRef<string | null>(null);
  const revalidationRequestIdRef = useRef(0);
  const fetchHierarchyRequestIdRef = useRef(0);
  const fetchHierarchyAbortControllerRef = useRef<AbortController | null>(null);

  organizationsRef.current = organizations;
  projectsRef.current = projects;
  pathnameRef.current = pathname;

  const clearHierarchy = useCallback(() => {
    setOrganizations([]);
    setProjects([]);
    setCurrentOrganizationState(null);
    setCurrentProjectState(null);
    selectionPathRef.current = null;
    explicitSelectionRef.current = null;
    persistSelection({
      organization: null,
      project: null,
    });
  }, []);

  const resetToLogin = useCallback(async () => {
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    clearHierarchy();
    router.replace("/login");
    router.refresh();
  }, [clearHierarchy, router, supabase]);

  const refreshServerSession = useCallback(async () => {
    const {
      data: { session },
      error,
    } = await supabase.auth.refreshSession();

    if (error || !session) {
      await resetToLogin();
      return false;
    }

    return true;
  }, [resetToLogin, supabase]);

  const fetchWithSession = useCallback(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      let response = await fetch(input, init);

      if (response.status !== 401) {
        return response;
      }

      const refreshed = await refreshServerSession();
      if (!refreshed) {
        return response;
      }

      response = await fetch(input, init);
      if (response.status === 401) {
        await resetToLogin();
      }

      return response;
    },
    [refreshServerSession, resetToLogin]
  );

  const applySelection = useCallback(
    (
      nextOrganizations: Organization[],
      nextProjects: Project[],
      preference: HierarchyPreference
    ) => {
      const selection = resolveHierarchySelection(
        nextOrganizations,
        nextProjects,
        preference
      );

      setCurrentOrganizationState(selection.organization);
      setCurrentProjectState(selection.project);
      persistSelection(selection);

      return selection;
    },
    []
  );

  const applyExplicitSelection = (
    nextOrganizations: Organization[],
    nextProjects: Project[],
    preference: HierarchyPreference
  ) => {
    explicitSelectionRef.current = {
      pathname: pathnameRef.current,
      preference,
    };
    return applySelection(nextOrganizations, nextProjects, preference);
  };

  const resolveSnapshotPreference = useCallback((): HierarchyPreference => {
    const preference = mergePreference(
      resolveStoredPreference(),
      resolvePathPreference(pathnameRef.current)
    );
    const explicitSelection = explicitSelectionRef.current;
    return mergePreference(
      preference,
      explicitSelection?.pathname === pathnameRef.current
        ? explicitSelection.preference
        : null
    );
  }, []);

  const fetchHierarchySnapshot = useCallback(
    async (signal?: AbortSignal): Promise<HierarchySnapshot | null> => {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw sessionError;
      }

      const user = session?.user ?? null;

      if (!user) {
        currentUserIdRef.current = null;
        clearHierarchy();
        return null;
      }

      currentUserIdRef.current = user.id;

      const [organizationsRes, projectsRes] = await Promise.all([
        fetchWithSession("/api/organizations", { signal }),
        fetchWithSession("/api/projects", { signal }),
      ]);

      const failedResponses = [
        organizationsRes,
        projectsRes,
      ].filter((response) => !response.ok);

      if (failedResponses.length > 0) {
        const errorMessages = await Promise.all(
          failedResponses.map(async (response) => {
            const payload = (await response.json().catch(() => null)) as {
              error?: string;
            } | null;

            return payload?.error || response.statusText;
          })
        );

        throw new Error(errorMessages.join(" | "));
      }

      const [organizationsData, projectsData] =
        await Promise.all([
          organizationsRes.json(),
          projectsRes.json(),
        ]);

      return {
        organizations: (organizationsData.organizations || []) as Organization[],
        projects: (projectsData.projects || []) as Project[],
      };
    },
    [clearHierarchy, fetchWithSession, supabase]
  );

  const fetchHierarchySnapshotWithRetry = useCallback(
    async (signal?: AbortSignal): Promise<HierarchySnapshot | null> => {
      try {
        return await fetchHierarchySnapshot(signal);
      } catch (err) {
        if (signal?.aborted || !isTransientHierarchyFetchError(err)) {
          throw err;
        }

        try {
          return await fetchHierarchySnapshot(signal);
        } catch (retryErr) {
          if (
            signal?.aborted ||
            isTransientHierarchyFetchError(retryErr)
          ) {
            return null;
          }

          throw retryErr;
        }
      }
    },
    [fetchHierarchySnapshot]
  );

  const fetchHierarchy = useCallback(async () => {
    const requestId = fetchHierarchyRequestIdRef.current + 1;
    fetchHierarchyRequestIdRef.current = requestId;
    fetchHierarchyAbortControllerRef.current?.abort();

    const abortController = new AbortController();
    fetchHierarchyAbortControllerRef.current = abortController;
    const { signal } = abortController;

    try {
      const snapshot = await fetchHierarchySnapshotWithRetry(signal);
      if (!snapshot || signal.aborted) return;
      if (requestId !== fetchHierarchyRequestIdRef.current) return;

      const nextOrganizations = snapshot.organizations;
      const nextProjects = snapshot.projects;

      setOrganizations(nextOrganizations);
      setProjects(nextProjects);

      applySelection(
        nextOrganizations,
        nextProjects,
        resolveSnapshotPreference()
      );
      selectionPathRef.current = pathnameRef.current || null;
      lastRevalidationPathRef.current = pathnameRef.current || null;
    } catch (err) {
      if (
        signal.aborted ||
        requestId !== fetchHierarchyRequestIdRef.current ||
        isAbortLikeError(err)
      ) {
        return;
      }

      console.error("Failed to fetch ownership hierarchy", err);
    } finally {
      if (requestId === fetchHierarchyRequestIdRef.current) {
        fetchHierarchyAbortControllerRef.current = null;
        setIsLoading(false);
      }
    }
  }, [applySelection, fetchHierarchySnapshotWithRetry, resolveSnapshotPreference]);

  const revalidateHierarchy = useCallback(
    async (signal?: AbortSignal) => {
      const requestId = revalidationRequestIdRef.current + 1;
      revalidationRequestIdRef.current = requestId;

      try {
        const snapshot = await fetchHierarchySnapshotWithRetry(signal);
        if (!snapshot || signal?.aborted) return;
        if (requestId !== revalidationRequestIdRef.current) return;

        const organizationsChanged = !areOrganizationsEqual(
          organizationsRef.current,
          snapshot.organizations
        );
        const projectsChanged = !areProjectsEqual(
          projectsRef.current,
          snapshot.projects
        );

        if (
          !organizationsChanged &&
          !projectsChanged
        ) {
          return;
        }

        const nextOrganizations = organizationsChanged
          ? snapshot.organizations
          : organizationsRef.current;
        const nextProjects = projectsChanged
          ? snapshot.projects
          : projectsRef.current;

        if (organizationsChanged) setOrganizations(nextOrganizations);
        if (projectsChanged) setProjects(nextProjects);

        applySelection(
          nextOrganizations,
          nextProjects,
          resolveSnapshotPreference()
        );
      } catch (err) {
        if (signal?.aborted || isAbortLikeError(err)) return;
        console.error("Failed to revalidate ownership hierarchy", err);
      }
    },
    [applySelection, fetchHierarchySnapshotWithRetry, resolveSnapshotPreference]
  );

  const updateOrganization = async (
    id: string,
    name: string,
    description?: string
  ) => {
    const res = await fetchWithSession(`/api/organizations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description }),
    });

    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || "Failed to update organization");
    }

    await fetchHierarchy();
  };

  const deleteOrganization = async (id: string) => {
    const res = await fetchWithSession(`/api/organizations/${id}`, {
      method: "DELETE",
    });

    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || "Failed to delete organization");
    }

    await fetchHierarchy();
  };

  const createOrganization = async (name: string, description?: string) => {
    const res = await fetchWithSession("/api/organizations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), description }),
    });

    const data = await res.json();
    if (!res.ok || !data.organization) {
      throw new Error(data.error || "Failed to create organization");
    }

    const nextOrganizations = [...organizations, data.organization].sort(
      (a, b) => a.name.localeCompare(b.name)
    );
    setOrganizations(nextOrganizations);
    const selection = applyExplicitSelection(nextOrganizations, projects, {
      organizationId: data.organization.id,
    });

    return selection.organization || data.organization;
  };

  const updateProject = async (
    id: string,
    name: string,
    description?: string
  ) => {
    const res = await fetchWithSession(`/api/projects/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description }),
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || "Failed to update project");
    }

    await fetchHierarchy();
  };

  const createProject = async (
    name: string,
    organizationId?: string,
    description?: string
  ) => {
    const resolvedOrganizationId = organizationId || currentOrganization?.id;
    if (!resolvedOrganizationId) {
      throw new Error("Select an organization first");
    }

    const res = await fetchWithSession("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        organization_id: resolvedOrganizationId,
        description,
      }),
    });

    const data = await res.json();
    if (!res.ok || !data.project) {
      throw new Error(data.error || "Failed to create project");
    }

    const nextProjects = [...projects, data.project].sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    setProjects(nextProjects);
    const selection = applyExplicitSelection(organizations, nextProjects, {
      organizationId: resolvedOrganizationId,
      projectId: data.project.id,
    });

    return selection.project || data.project;
  };

  // Initialize per session; route changes use background revalidation below.
  useEffect(() => {
    if (isAuthRoute) {
      currentUserIdRef.current = null;
      lastRevalidationPathRef.current = null;
      clearHierarchy();
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    void fetchHierarchy();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session) {
        currentUserIdRef.current = null;
        clearHierarchy();
        setIsLoading(false);
        return;
      }

      if (event === "TOKEN_REFRESHED") {
        currentUserIdRef.current = session.user.id;
        return;
      }

      if (
        event === "SIGNED_IN" &&
        session.user.id !== currentUserIdRef.current
      ) {
        setIsLoading(true);
        void fetchHierarchy();
        return;
      }

      if (event === "USER_UPDATED") {
        currentUserIdRef.current = session.user.id;
        void fetchHierarchy();
      }
    });

    return () => {
      fetchHierarchyAbortControllerRef.current?.abort();
      fetchHierarchyAbortControllerRef.current = null;
      subscription.unsubscribe();
    };
  }, [clearHierarchy, fetchHierarchy, isAuthRoute, supabase]);

  useLayoutEffect(() => {
    if (explicitSelectionRef.current?.pathname !== pathname) {
      explicitSelectionRef.current = null;
    }
    if (isLoading || organizations.length === 0) return;
    if (selectionPathRef.current === pathname) return;

    const pathPreference = resolvePathPreference(pathname);
    if (!pathPreference) {
      selectionPathRef.current = pathname;
      return;
    }
    // A newly created or externally added project may require a fresh snapshot.
    if (!projects.some((project) => project.id === pathPreference.projectId)) return;
    selectionPathRef.current = pathname;

    applySelection(
      organizations,
      projects,
      mergePreference(resolveStoredPreference(), pathPreference)
    );
  }, [
    applySelection,
    isLoading,
    organizations,
    pathname,
    projects,
  ]);

  useEffect(() => {
    if (isLoading || !isHierarchyRoutePath(pathname)) return;
    if (lastRevalidationPathRef.current === pathname) return;

    lastRevalidationPathRef.current = pathname || null;
    const controller = new AbortController();

    void revalidateHierarchy(controller.signal);

    return () => {
      controller.abort();
    };
  }, [isLoading, pathname, revalidateHierarchy]);

  const deleteProject = async (id: string) => {
    const res = await fetchWithSession(`/api/projects/${id}`, {
      method: "DELETE",
    });

    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || "Failed to delete project");
    }

    await fetchHierarchy();
  };

  const setCurrentOrganization = (organization: Organization) => {
    applyExplicitSelection(organizations, projects, {
      organizationId: organization.id,
      projectId:
        currentProject?.organization_id === organization.id
          ? currentProject.id
          : null,
    });
  };

  const setCurrentProject = (project: Project) => {
    applyExplicitSelection(organizations, projects, {
      organizationId: project.organization_id,
      projectId: project.id,
    });
  };

  return (
    <ProjectContext.Provider
      value={{
        currentOrganization,
        organizations,
        currentProject,
        projects,
        setCurrentOrganization,
        setCurrentProject,
        isLoading,
        refreshHierarchy: fetchHierarchy,
        refreshProjects: fetchHierarchy,
        createOrganization,
        updateOrganization,
        deleteOrganization,
        createProject,
        updateProject,
        deleteProject,
      }}
    >
      {children}
    </ProjectContext.Provider>
  );
}

export const useProject = () => {
  const context = useContext(ProjectContext);
  if (!context)
    throw new Error("useProject must be used within ProjectProvider");
  return context;
};
