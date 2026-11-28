"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PRIMARY_NAV, resolvePrimarySection, type PrimarySectionKey } from "./navigation";
import { readSidebarCollapsed, storeSidebarCollapsed } from "./sidebarState";
import { buildProjectHref, getProjectIdFromPath, useProject } from "@/src/features/platform";
import {
  Bot,
  Boxes,
  FlaskConical,
  Network,
  Server,
  HelpCircle,
  User,
  Building2,
  FolderKanban,
  BarChart3,
  Search,
  ChevronsUpDown,
  Check,
  Plus,
  Loader2,
  LogOut,
  X,
  Pencil,
  KeyRound,
} from "lucide-react";
import Image from "next/image";
import { AppNavTrack, AppNavTrackItem } from "@/src/components/ui/AppNavTrack";
import { ModalPortal } from "@/src/components/ui/ModalPortal";
import {
  DIALOG_CLOSE_BUTTON_CLASS,
  DIALOG_DESCRIPTION_CLASS,
  DIALOG_HEADER_CLASS,
  DIALOG_INPUT_CLASS,
  DIALOG_TITLE_CLASS,
} from "@/src/components/ui/dialogStyles";
import { confirmWorkspaceChange } from "@/src/features/authoring/workspace";
import { EntityDeleteDialog, EntityIdentityDialog } from "@/src/features/platform";
import { createClient } from "@/src/infrastructure/supabase/client";
import { useToast } from "@/src/components/layout/Toast";

type SelectorKey = "organization" | "project";
type ScopeEntityType = SelectorKey;
const APP_NAME = "Trellis";
const SCOPE_DIALOG_ANIMATION_MS = 300;
const APP_HELP_RETURN_PATH_STORAGE_KEY = "app-help-return-path";
const SIDEBAR_WIDTH_CLASS = "w-[10rem]";
const SIDEBAR_COLLAPSED_WIDTH_CLASS = "w-16";
// Set on <html> by the root layout's pre-paint script, before AppChrome mounts.
const SKELETON_COLLAPSED_CLASS = "[html[data-sidebar-collapsed=true]_&]:w-16";
// DIALOG_PANEL_CLASS without its enter animation: the scope dialog transitions
// both in and out, driven by data-state.
const SCOPE_DIALOG_PANEL_CLASS =
  "flex max-h-[calc(100dvh-2rem)] w-full max-w-5xl flex-col overflow-hidden rounded-[12px] border border-slate-200 bg-white shadow-[0_24px_56px_-20px_rgba(15,23,42,.4),0_2px_6px_rgba(15,23,42,.06)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform";

function readStoredHelpReturnPath(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return window.sessionStorage.getItem(APP_HELP_RETURN_PATH_STORAGE_KEY);
  } catch {
    return null;
  }
}

type ScopeLauncherButtonProps = {
  projectName: string;
  collapsed: boolean;
  /** Hover and focus handlers for the collapsed rail's tooltip. */
  railTooltipProps?: RailTooltipProps;
  onOpenScopeDialog: () => void;
};

type RailTooltipProps = {
  onPointerEnter: (event: React.PointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
  onFocus: (event: React.FocusEvent<HTMLElement>) => void;
  onBlur: () => void;
};

function ScopeLauncherButton({
  projectName,
  collapsed,
  railTooltipProps,
  onOpenScopeDialog,
}: ScopeLauncherButtonProps) {
  if (collapsed) {
    return (
      <button
        data-testid="scope-launcher"
        type="button"
        onClick={onOpenScopeDialog}
        aria-label={`Choose scope and project. Current project: ${projectName}`}
        {...railTooltipProps}
        className="flex h-10 w-full cursor-pointer items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300/80"
      >
        <FolderKanban aria-hidden="true" className="h-4 w-4" />
      </button>
    );
  }

  return (
    <button
      data-testid="scope-launcher"
      type="button"
      onClick={onOpenScopeDialog}
      aria-label={`Choose scope and project. Current project: ${projectName}`}
      title={`${projectName} — choose organization and project`}
      className="group/scope flex h-10 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-xl px-1.5 text-left transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300/80"
    >
      <span className="pointer-events-none flex min-w-0 flex-1 flex-col">
        <span className="text-[10px] font-medium leading-tight text-slate-400">
          Project
        </span>
        <span className="truncate text-[12px] font-semibold leading-tight text-slate-800">
          {projectName}
        </span>
      </span>
      <ChevronsUpDown className="pointer-events-none h-3.5 w-3.5 shrink-0 text-slate-400 transition-colors group-hover/scope:text-slate-600" />
    </button>
  );
}

type ScopeEntityRowProps = {
  name: string;
  description?: string;
  isSelected: boolean;
  ctaLabel?: string;
  onSelect: () => void;
  onEdit: () => void;
};

function ScopeEntityRow({
  name,
  description,
  isSelected,
  ctaLabel,
  onSelect,
  onEdit,
}: ScopeEntityRowProps) {
  return (
    <div
      data-testid="scope-entity-row"
      data-selected={isSelected ? "true" : "false"}
      className={`group/row flex min-w-0 items-center gap-1 pr-1.5 transition-colors ${
        isSelected ? "bg-slate-50" : "hover:bg-slate-50"
      }`}
    >
      <button
        data-testid="scope-entity-select"
        type="button"
        onClick={onSelect}
        aria-pressed={isSelected}
        className="flex min-h-[50px] min-w-0 flex-1 items-center gap-3 py-2 pl-3 pr-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-slate-500"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-pane-body font-[650] leading-5 text-slate-900">{name}</span>
          <span
            title={description?.trim() || undefined}
            className={`block truncate text-pane-meta leading-[18px] ${description?.trim() ? "text-slate-500" : "text-slate-400"}`}
          >
            {description?.trim() || "No description yet"}
          </span>
        </span>
        {isSelected ? (
          <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-900" />
        ) : ctaLabel ? (
          <span className="shrink-0 text-pane-meta font-semibold text-slate-400 transition-colors group-hover/row:text-slate-600">
            {ctaLabel}
          </span>
        ) : null}
      </button>
      <button
        data-testid="scope-entity-edit"
        type="button"
        onClick={onEdit}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-[7px] text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500"
        aria-label={`Edit ${name}`}
        title={`Edit ${name}`}
      >
        <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

type ScopeDialogSectionProps = {
  testId: string;
  title: string;
  icon: React.ReactNode;
  searchValue: string;
  searchPlaceholder: string;
  showSearch: boolean;
  emptyLabel: string;
  createLabel: string;
  createDisabled?: boolean;
  onSearchChange: (value: string) => void;
  onCreate: () => void;
  children: React.ReactNode;
};

function ScopeDialogSection({
  testId,
  title,
  icon,
  searchValue,
  searchPlaceholder,
  showSearch,
  emptyLabel,
  createLabel,
  createDisabled = false,
  onSearchChange,
  onCreate,
  children,
}: ScopeDialogSectionProps) {
  const hasItems = Array.isArray(children)
    ? children.length > 0
    : Boolean(children);

  return (
    <section
      data-testid={testId}
      aria-label={title}
      className="flex h-[min(30rem,calc(100dvh-18rem))] max-h-[30rem] min-w-0 flex-col overflow-hidden rounded-[10px] border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)]"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-3 py-2.5">
        <span
          aria-hidden="true"
          className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[7px] border border-slate-200 bg-slate-50 text-slate-600 [&_svg]:h-[15px] [&_svg]:w-[15px]"
        >
          {icon}
        </span>
        <h3 className="min-w-0 truncate text-pane-section font-[650] text-slate-900">{title}</h3>
      </div>
      {showSearch ? (
        <div className="relative shrink-0 border-b border-slate-100 bg-slate-50/60 px-3 py-2">
          <Search aria-hidden="true" className="pointer-events-none absolute left-5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            data-testid={`${testId}-search`}
            type="text"
            aria-label={searchPlaceholder.replace(/\.+$/, "")}
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            className={`${DIALOG_INPUT_CLASS} h-[30px] pl-8`}
          />
        </div>
      ) : null}
      <div className="app-scrollbar min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
        {hasItems ? (
          children
        ) : (
          <p className="px-3 py-8 text-center text-pane-meta text-slate-400">
            {emptyLabel}
          </p>
        )}
      </div>
      <div className="shrink-0 border-t border-slate-100 p-1.5">
        <button
          data-testid={`${testId}-create`}
          type="button"
          onClick={onCreate}
          disabled={createDisabled}
          className="flex h-8 w-full items-center gap-1.5 rounded-[7px] px-2 text-pane-body font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
        >
          <Plus aria-hidden="true" className="h-4 w-4" />
          {createLabel}
        </button>
      </div>
    </section>
  );
}

export function AppChromeSidebarSkeleton() {
  return (
    <aside
      className={`app-sidebar-rail flex shrink-0 flex-col gap-4 overflow-hidden px-3 py-4 ${SIDEBAR_WIDTH_CLASS} ${SKELETON_COLLAPSED_CLASS}`}
    >
      <div className="h-8 w-28 rounded-[10px] bg-slate-100 [html[data-sidebar-collapsed=true]_&]:w-full" />
      <div className="h-12 w-full rounded-2xl bg-slate-100" />
      <AppNavTrack className="h-48 w-full rounded-[22px]" />
      <div className="mt-auto flex items-center gap-2 [html[data-sidebar-collapsed=true]_&]:flex-col">
        <AppNavTrack className="h-10 w-10 rounded-2xl" />
        <AppNavTrack className="h-10 w-10 rounded-2xl" />
      </div>
    </aside>
  );
}

type ScopeIdentityDialogState =
  | {
      mode: "create";
      entityType: ScopeEntityType;
    }
  | {
      mode: "edit";
      entityType: ScopeEntityType;
      id: string;
      name: string;
      description?: string;
    };

type ScopeDeleteDialogState = {
  entityType: ScopeEntityType;
  entityLabel: string;
  id: string;
  name: string;
};

export function AppChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const { addToast } = useToast();
  const activeSection = resolvePrimarySection(pathname);
  const isHelpActive = pathname.startsWith("/help");
  const helpQueryReturnTo = searchParams.get("returnTo")?.trim() || null;
  const searchParamsValue = searchParams.toString();
  const currentRoute =
    searchParamsValue.length > 0 ? `${pathname}?${searchParamsValue}` : pathname;

  const {
    currentOrganization,
    organizations,
    currentProject,
    projects,
    setCurrentOrganization,
    setCurrentProject,
    createOrganization,
    updateOrganization,
    deleteOrganization,
    createProject,
    updateProject,
    deleteProject,
  } = useProject();
  const [isScopeDialogOpen, setIsScopeDialogOpen] = useState(false);
  const [isScopeDialogMounted, setIsScopeDialogMounted] = useState(false);
  const [isScopeDialogVisible, setIsScopeDialogVisible] = useState(false);
  const [searchBySelector, setSearchBySelector] = useState<
    Record<SelectorKey, string>
  >({
    organization: "",
    project: "",
  });
  const [identityDialog, setIdentityDialog] =
    useState<ScopeIdentityDialogState | null>(null);
  const [deleteDialog, setDeleteDialog] =
    useState<ScopeDeleteDialogState | null>(null);
  const userMenuButtonRef = useRef<HTMLButtonElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const [helpReturnPath, setHelpReturnPath] = useState<string | null>(() =>
    readStoredHelpReturnPath()
  );
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  // AppChromeClient mounts AppChrome only after hydration, so the stored
  // preference can be read on the first render without a mismatch.
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(readSidebarCollapsed);
  // The collapsed rail's labels show in a tooltip at once on hover or focus,
  // portaled so the scrolling nav list cannot clip it.
  const [railTooltip, setRailTooltip] = useState<
    { label: string; top: number; left: number } | null
  >(null);
  const showRailTooltip = (element: HTMLElement, label: string) => {
    const rect = element.getBoundingClientRect();
    setRailTooltip({ label, top: rect.top + rect.height / 2, left: rect.right + 10 });
  };
  const hideRailTooltip = () => setRailTooltip(null);
  const railTooltipProps = (label: string): RailTooltipProps | undefined =>
    isSidebarCollapsed
      ? {
          onPointerEnter: (event) => showRailTooltip(event.currentTarget, label),
          onPointerLeave: hideRailTooltip,
          // Only keyboard focus shows the tooltip: when the window regains
          // focus, the browser refocuses the last-clicked item, and that must
          // not reopen a tooltip the pointer has already left.
          onFocus: (event) => {
            if (event.currentTarget.matches(":focus-visible")) {
              showRailTooltip(event.currentTarget, label);
            }
          },
          onBlur: hideRailTooltip,
        }
      : undefined;
  const toggleSidebar = () => {
    setIsUserMenuOpen(false);
    hideRailTooltip();
    setIsSidebarCollapsed((current) => {
      storeSidebarCollapsed(!current);
      return !current;
    });
  };
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const userDisplayName = userEmail?.split("@")[0]?.trim() ?? "";
  const [isSigningOut, setIsSigningOut] = useState(false);
  const storedHelpReturnPath = readStoredHelpReturnPath();
  const helpReturnHref =
    helpQueryReturnTo ?? storedHelpReturnPath ?? helpReturnPath ?? buildProjectHref(currentProject?.id);
  const helpDestination = `/help?returnTo=${encodeURIComponent(currentRoute)}`;

  useEffect(() => {
    if (!pathname.startsWith("/help")) {
      setHelpReturnPath((current) =>
        current === currentRoute ? current : currentRoute
      );

      try {
        window.sessionStorage.setItem(
          APP_HELP_RETURN_PATH_STORAGE_KEY,
          currentRoute
        );
      } catch {}
    }
  }, [currentRoute, pathname]);

  const showOrganizationSearch = organizations.length > 5;
  const organizationSearchTerm = showOrganizationSearch
    ? searchBySelector.organization.toLowerCase()
    : "";
  const organizationOptions = organizations.filter((organization) =>
    organization.name.toLowerCase().includes(organizationSearchTerm)
  );
  const scopedProjects = useMemo(
    () =>
      projects.filter(
        (project) => project.organization_id === currentOrganization?.id
      ),
    [currentOrganization?.id, projects]
  );
  const showProjectSearch = scopedProjects.length > 5;
  const projectSearchTerm = showProjectSearch
    ? searchBySelector.project.toLowerCase()
    : "";
  const filteredProjects = scopedProjects.filter((project) =>
    project.name.toLowerCase().includes(projectSearchTerm)
  );

  useEffect(() => {
    let timeoutId: number | null = null;
    let frameId: number | null = null;

    if (isScopeDialogOpen) {
      setIsScopeDialogMounted(true);
      frameId = window.requestAnimationFrame(() => {
        frameId = window.requestAnimationFrame(() => {
          setIsScopeDialogVisible(true);
        });
      });
    } else if (isScopeDialogMounted) {
      setIsScopeDialogVisible(false);
      timeoutId = window.setTimeout(() => {
        setIsScopeDialogMounted(false);
      }, SCOPE_DIALOG_ANIMATION_MS);
    }

    return () => {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [isScopeDialogMounted, isScopeDialogOpen]);

  useEffect(() => {
    // INITIAL_SESSION populates the display email without another auth request.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user.email?.trim() || null);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;

      if (userMenuButtonRef.current?.contains(target)) return;
      if (userMenuRef.current?.contains(target)) return;

      setIsUserMenuOpen(false);
    };

    if (isUserMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isUserMenuOpen]);

  const setSearch = (selector: SelectorKey, value: string) => {
    setSearchBySelector((current) => ({ ...current, [selector]: value }));
  };

  const openCreateDialog = (entityType: ScopeEntityType) => {
    setIdentityDialog({ mode: "create", entityType });
  };

  const openEditDialog = (
    entityType: ScopeEntityType,
    entity: { id: string; name: string; description?: string }
  ) => {
    setIdentityDialog({
      mode: "edit",
      entityType,
      id: entity.id,
      name: entity.name,
      description: entity.description,
    });
  };

  const openDeleteDialogForIdentity = () => {
    if (!identityDialog || identityDialog.mode !== "edit") {
      return;
    }

    setDeleteDialog({
      entityType: identityDialog.entityType,
      entityLabel:
        identityDialog.entityType.charAt(0).toUpperCase() +
        identityDialog.entityType.slice(1),
      id: identityDialog.id,
      name: identityDialog.name,
    });
  };

  const closeScopeDialog = (restoreSelection = true) => {
    if (restoreSelection) {
      const projectId = getProjectIdFromPath(pathname);
      const project = projects.find(item => item.id === projectId);
      if (project && (currentProject?.id !== project.id || currentOrganization?.id !== project.organization_id)) {
        setCurrentProject(project);
      }
    }
    setIsScopeDialogOpen(false);
  };

  const handleOrganizationSelect = (organizationId: string) => {
    const organization = organizations.find(
      (item) => item.id === organizationId
    );
    if (!organization) return;

    void confirmWorkspaceChange(() => {
      setSearchBySelector((current) => ({
        ...current,
        project: "",
      }));
      setCurrentOrganization(organization);
    });
  };

  const handleProjectSelect = (projectId: string) => {
    const project = scopedProjects.find((item) => item.id === projectId);
    if (!project) return;

    closeScopeDialog(false);

    void confirmWorkspaceChange(() => {
      setCurrentProject(project);
      router.push(buildProjectHref(project.id));
    });
  };

  const handleCreateOrganization = () => {
    openCreateDialog("organization");
  };

  const handleCreateProject = () => {
    openCreateDialog("project");
  };

  const handleIdentitySubmit = async (name: string, description: string) => {
    if (!identityDialog) return;

    if (identityDialog.mode === "create") {
      const didConfirm = await confirmWorkspaceChange(async () => {
        if (identityDialog.entityType === "organization") {
          await createOrganization(name, description);
          setSearchBySelector((current) => ({
            ...current,
            project: "",
          }));
          addToast("Organization created", "success");
          return;
        }

        const project = await createProject(
          name,
          currentOrganization?.id,
          description
        );
        closeScopeDialog(false);
        addToast("Project created", "success");
        router.push(buildProjectHref(project.id));
      });

      return didConfirm;
    }

    if (identityDialog.entityType === "organization") {
      await updateOrganization(identityDialog.id, name, description);
      addToast("Organization updated", "success");
      return;
    }

    await updateProject(identityDialog.id, name, description);
    addToast("Project updated", "success");
  };

  const handleDeleteEntity = async (id: string) => {
    if (!deleteDialog) return;

    if (deleteDialog.entityType === "organization") {
      await deleteOrganization(id);
      addToast("Organization deleted", "success");
    } else {
      await deleteProject(id);
      addToast("Project deleted", "success");
    }

    setIdentityDialog(null);
    setDeleteDialog(null);

    const deletingCurrentSelection =
      (deleteDialog.entityType === "organization" &&
        currentOrganization?.id === id) ||
      (deleteDialog.entityType === "project" && currentProject?.id === id);
    if (deletingCurrentSelection && getProjectIdFromPath(pathname)) {
      router.push("/");
    }
  };

  const handleSignOut = async () => {
    if (isSigningOut) return;

    setIsSigningOut(true);

    try {
      await supabase.auth.signOut({ scope: "local" });
      setIsUserMenuOpen(false);
      router.replace("/login");
      router.refresh();
    } catch (err: unknown) {
      console.error("Failed to sign out:", err);
      addToast(
        err instanceof Error ? err.message : "Failed to sign out",
        "error"
      );
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleOpenPasswordSettings = () => {
    setIsUserMenuOpen(false);
    router.push("/account/password");
  };

  const getNavIcon = (key: string, isActive: boolean) => {
    const className = `h-4 w-4 shrink-0 ${
      isActive
        ? ["apps", "keys", "agents", "analytics", "playground", "skills", "mcpServers"].includes(key)
          ? "text-white"
          : "text-[var(--app-primary-ink)]"
        : "text-slate-500"
    }`;
    switch (key) {
      case "apps":
        return <Boxes className={className} />;
      case "keys":
        return <KeyRound className={className} />;
      case "agents":
        return <Bot className={className} />;
      case "analytics":
        return <BarChart3 className={className} />;
      case "playground":
        return <FlaskConical className={className} />;
      case "skills":
        return <Network className={className} />;
      case "mcpServers":
        return <Server className={className} />;
      default:
        return null;
    }
  };

  const getNavActiveClassName = (key: string) => {
    switch (key) {
      case "agents":
        return "border-transparent bg-[linear-gradient(135deg,var(--color-fuchsia-500)_0%,var(--color-purple-600)_100%)] bg-clip-padding text-white shadow-[0_8px_16px_-10px_color-mix(in_srgb,var(--color-fuchsia-300)_80%,transparent)]";
      case "analytics":
        return "border-transparent bg-[linear-gradient(135deg,var(--color-slate-600)_0%,var(--color-slate-900)_100%)] bg-clip-padding text-white shadow-[0_8px_16px_-10px_color-mix(in_srgb,var(--color-slate-300)_82%,transparent)]";
      case "apps":
        return "border-transparent bg-[linear-gradient(135deg,var(--color-sky-500)_0%,var(--color-blue-600)_100%)] bg-clip-padding text-white shadow-[0_8px_16px_-10px_color-mix(in_srgb,var(--color-sky-300)_80%,transparent)]";
      case "keys":
        return "border-transparent bg-[linear-gradient(135deg,var(--color-rose-500)_0%,var(--color-pink-600)_100%)] bg-clip-padding text-white shadow-[0_8px_16px_-10px_color-mix(in_srgb,var(--color-rose-300)_80%,transparent)]";
      case "playground":
        return "border-transparent bg-orange-600 text-white";
      case "skills":
        return "border-transparent bg-[linear-gradient(135deg,var(--color-violet-500)_0%,var(--color-indigo-700)_100%)] bg-clip-padding text-white shadow-[0_8px_16px_-10px_color-mix(in_srgb,var(--color-violet-300)_80%,transparent)]";
      case "mcpServers":
        return "border-transparent bg-[linear-gradient(135deg,var(--color-emerald-500)_0%,var(--color-teal-600)_100%)] bg-clip-padding text-white shadow-[0_8px_16px_-10px_color-mix(in_srgb,var(--color-emerald-300)_82%,transparent)]";
      default:
        return undefined;
    }
  };

  const sidebarGroups = [
    {
      label: "Library",
      items: PRIMARY_NAV.filter((item) => item.scope === "library"),
    },
    {
      label: "Project",
      items: PRIMARY_NAV.filter((item) => item.scope === "project"),
    },
  ];

  const getNavHref = (key: PrimarySectionKey) => {
    const projectId = getProjectIdFromPath(pathname) ?? currentProject?.id;
    if (!projectId && key === "analytics") return "/skills";
    return buildProjectHref(projectId, key === "mcpServers" ? "mcp-servers" : key);
  };

  const getSidebarNavLabel = (key: string, defaultLabel: string) => {

    if (key === "mcpServers") {
      return "MCP";
    }

    return defaultLabel;
  };

  const handleSidebarNavigate = (key: string, href: string) => {
    const requiresProject = key === "analytics";
    if (requiresProject && !currentProject) {
      setIsUserMenuOpen(false);
      setIsScopeDialogOpen(true);
      return;
    }

    closeScopeDialog();

    void confirmWorkspaceChange(() => {
      router.push(href);
    });
  };

  return (
    <div className="app-shell flex h-screen flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          data-testid="sidebar-nav"
          data-collapsed={isSidebarCollapsed ? "true" : "false"}
          className={`app-sidebar-rail relative z-20 flex shrink-0 flex-col ${isSidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH_CLASS : SIDEBAR_WIDTH_CLASS}`}
        >
          <div className="flex h-16 items-center gap-2.5 pb-3 pl-5 pr-3 pt-4">
            <Image src="/logo.svg" width={25} height={23} alt={APP_NAME} className="shrink-0" />
            {!isSidebarCollapsed && (
              <span className="type-ui text-[22px] font-semibold leading-none tracking-[-0.03em] text-slate-700">
                {APP_NAME}
              </span>
            )}
          </div>
          {/* The sidebar's edge is the toggle: a thin strip over the border line
              with a resize cursor, focusable for keyboard users. */}
          <button
            data-testid="sidebar-toggle"
            type="button"
            onClick={toggleSidebar}
            aria-expanded={!isSidebarCollapsed}
            aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={`absolute inset-y-0 -right-1 z-30 w-2 outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:bg-transparent after:transition-colors focus-visible:after:bg-slate-400 ${isSidebarCollapsed ? "cursor-e-resize" : "cursor-w-resize"}`}
          />
          <div className="border-b border-[var(--app-border)] px-3 pb-3">
            <ScopeLauncherButton
              collapsed={isSidebarCollapsed}
              railTooltipProps={railTooltipProps(currentProject?.name || "Select project")}
              projectName={currentProject?.name || "Select project"}
              onOpenScopeDialog={() => {
                hideRailTooltip();
                setIsUserMenuOpen(false);
                setIsScopeDialogOpen(true);
              }}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-3" onScroll={hideRailTooltip}>
            {sidebarGroups.map((group, groupIndex) => (
              <div
                key={group.label}
                className={groupIndex === 0 ? "" : "-mx-3 mt-4 border-t border-[var(--app-border)] px-3 pt-4"}
              >
                <p className={isSidebarCollapsed ? "sr-only" : "mb-1.5 px-1.5 text-left text-[10px] font-semibold uppercase leading-none tracking-[0.08em] text-slate-400"}>
                  {group.label}
                </p>
                <nav className="flex flex-col gap-1">
                  {group.items.map((item) => {
                    const href = getNavHref(item.key);
                    const sidebarLabel = getSidebarNavLabel(
                      item.key,
                      item.label
                    );
                    const isActive =
                      item.key === activeSection && !isHelpActive;
                    const isDisabled =
                      item.scope === "project" && !currentProject;
                    const navTitle = isDisabled
                      ? `Select a project to open ${sidebarLabel}`
                      : sidebarLabel;

                    return (
                      <AppNavTrackItem
                        as={Link}
                        key={item.key}
                        data-testid={`sidebar-link-${item.key}`}
                        href={href}
                        onClick={(event: React.MouseEvent) => {
                          event.preventDefault();
                          hideRailTooltip();
                          handleSidebarNavigate(item.key, href);
                        }}
                        active={isActive}
                        activeClassName={getNavActiveClassName(item.key)}
                        inactiveClassName={
                          isDisabled
                            ? "border border-transparent text-slate-300"
                            : undefined
                        }
                        className={`h-10 w-full justify-start px-1.5 py-2 ${isSidebarCollapsed ? "gap-0" : "gap-2"} ${isDisabled ? "cursor-pointer" : ""}`}
                        title={isSidebarCollapsed ? undefined : navTitle}
                        {...railTooltipProps(navTitle)}
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center">
                          {getNavIcon(item.key, isActive)}
                        </span>
                        <span className={isSidebarCollapsed ? "sr-only" : "min-w-0 whitespace-nowrap text-[13px] font-semibold leading-none tracking-[-0.01em]"}>
                          {sidebarLabel}
                        </span>
                      </AppNavTrackItem>
                    );
                  })}
                </nav>
              </div>
            ))}
          </div>
          <div className={`relative flex items-center gap-1 border-t border-[var(--app-border)] px-3 py-3 ${isSidebarCollapsed ? "flex-col" : ""}`}>
            <div className={isSidebarCollapsed ? "w-full" : "min-w-0 flex-1"}>
              <button
                data-testid="sidebar-user-menu"
                ref={userMenuButtonRef}
                type="button"
                onClick={() => {
                  hideRailTooltip();
                  setIsUserMenuOpen((current) => !current);
                }}
                aria-haspopup="menu"
                aria-expanded={isUserMenuOpen}
                aria-label="User Settings"
                className={`flex h-10 w-full min-w-0 items-center gap-2 rounded-xl px-1.5 text-left transition-colors ${
                  isUserMenuOpen ? "bg-slate-100" : "hover:bg-slate-100"
                }`}
                title={isSidebarCollapsed ? undefined : userEmail ?? "User Settings"}
                {...railTooltipProps(userEmail ?? "User Settings")}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[12px] font-semibold text-indigo-700">
                  {userDisplayName ? (
                    userDisplayName.charAt(0).toUpperCase()
                  ) : (
                    <User className="h-4 w-4" />
                  )}
                </span>
                <span className={isSidebarCollapsed ? "hidden" : "flex min-w-0 flex-col"}>
                  <span className="truncate text-[12px] font-semibold leading-tight text-slate-800">
                    {userDisplayName || "Account"}
                  </span>
                  {userDisplayName ? (
                    <span className="text-[10px] leading-tight text-slate-400">
                      Account
                    </span>
                  ) : null}
                </span>
              </button>
              {isUserMenuOpen && (
                <div
                  ref={userMenuRef}
                  role="menu"
                  className="app-menu-surface absolute bottom-[calc(100%+0.5rem)] left-3 z-50 w-72 overflow-hidden rounded-[24px] animate-in fade-in zoom-in-95"
                >
                  <div className="border-b border-slate-200/80 bg-slate-50/70 p-4">
                    <p className="app-label mb-1">Signed in as</p>
                    <p className="type-body truncate font-semibold text-slate-900">
                      {userEmail || "Unknown user"}
                    </p>
                  </div>
                  <div className="p-2">
                    <button
                      data-testid="sidebar-password-settings"
                      type="button"
                      role="menuitem"
                      onClick={handleOpenPasswordSettings}
                      className="type-ui mb-1 flex w-full items-center gap-2 rounded-2xl px-3 py-2.5 font-semibold text-slate-700 transition-colors hover:bg-slate-100"
                    >
                      <KeyRound className="h-4 w-4" />
                      Change password
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleSignOut}
                      disabled={isSigningOut}
                      className="type-ui flex w-full items-center gap-2 rounded-2xl px-3 py-2.5 font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isSigningOut ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <LogOut className="h-4 w-4" />
                      )}
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
            <Link
              data-testid="sidebar-help"
              href={isHelpActive ? helpReturnHref : helpDestination}
              onClick={(event) => {
                event.preventDefault();
                hideRailTooltip();
                closeScopeDialog();

                if (!isHelpActive) {
                  setHelpReturnPath(currentRoute);

                  try {
                    window.sessionStorage.setItem(
                      APP_HELP_RETURN_PATH_STORAGE_KEY,
                      currentRoute
                    );
                  } catch {}

                  void confirmWorkspaceChange(() =>
                    router.push(helpDestination)
                  );
                  return;
                }

                const destination =
                  readStoredHelpReturnPath() ?? helpReturnHref;
                void confirmWorkspaceChange(() => router.push(destination));
              }}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${isHelpActive ? "bg-slate-900 text-white shadow-sm" : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"}`}
              title={isSidebarCollapsed ? undefined : isHelpActive ? "Back to previous page" : "Help"}
              {...railTooltipProps(isHelpActive ? "Back to previous page" : "Help")}
              aria-label={isHelpActive ? "Back to previous page" : "Help"}
            >
              <HelpCircle className="h-[18px] w-[18px]" />
            </Link>
          </div>
        </aside>

        {isSidebarCollapsed && railTooltip && !isUserMenuOpen ? (
          <ModalPortal>
            <div
              aria-hidden="true"
              data-testid="sidebar-rail-tooltip"
              style={{ top: railTooltip.top, left: railTooltip.left }}
              className="pointer-events-none fixed z-[150] -translate-y-1/2 whitespace-nowrap rounded-[6px] bg-slate-900 px-2 py-1 text-pane-meta font-semibold text-white shadow-[0_6px_16px_-6px_rgba(15,23,42,.45)] before:absolute before:-left-1 before:top-1/2 before:h-2 before:w-2 before:-translate-y-1/2 before:rotate-45 before:bg-slate-900"
            >
              {railTooltip.label}
            </div>
          </ModalPortal>
        ) : null}

        <main className="app-main-region relative z-0 flex min-h-0 flex-1 flex-col overflow-y-auto">
          {children}
        </main>
      </div>

      {isScopeDialogMounted ? (
        <ModalPortal>
          <div
            data-testid="scope-selector-dialog"
            data-state={isScopeDialogVisible ? "open" : "closed"}
            className={`fixed inset-0 z-[120] flex items-center justify-center p-4 transition-[background-color,opacity] duration-300 ease-out sm:p-6 ${
              isScopeDialogVisible
                ? "bg-slate-900/40 opacity-100"
                : "pointer-events-none bg-slate-900/0 opacity-0"
            }`}
            role="dialog"
            aria-modal="true"
            aria-hidden={isScopeDialogVisible ? "false" : "true"}
            aria-labelledby="scope-dialog-title"
            aria-describedby="scope-dialog-description"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && isScopeDialogOpen) {
                closeScopeDialog();
              }
            }}
          >
          <div
            className={`${SCOPE_DIALOG_PANEL_CLASS} ${
              isScopeDialogVisible
                ? "translate-y-0 scale-100 opacity-100"
                : "translate-y-4 scale-[0.975] opacity-0"
            }`}
          >
            <div className={`${DIALOG_HEADER_CLASS} border-b border-slate-100 pb-4`}>
              <div className="min-w-0 flex-1">
                <h2 id="scope-dialog-title" className={DIALOG_TITLE_CLASS}>
                  Choose your organization and project
                </h2>
                <p id="scope-dialog-description" className={DIALOG_DESCRIPTION_CLASS}>
                  Pick an organization, then choose
                  the project you want to open in Trellis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => closeScopeDialog()}
                className={DIALOG_CLOSE_BUTTON_CLASS}
                aria-label="Close scope selector"
              >
                <X aria-hidden="true" />
              </button>
            </div>

            <div className="app-scrollbar min-h-0 flex-1 overflow-y-auto bg-slate-50/60 px-5 py-4 max-sm:px-4 xl:overflow-hidden">
              <div className="grid gap-4 xl:h-full xl:min-h-0 xl:grid-cols-2">
                <ScopeDialogSection
                  testId="scope-organizations-section"
                  title="Organizations"
                  icon={<Building2 className="h-4 w-4" />}
                  searchValue={searchBySelector.organization}
                  searchPlaceholder="Search organizations..."
                  showSearch={showOrganizationSearch}
                  emptyLabel="No organizations found"
                  createLabel="Create Organization"
                  onSearchChange={(value) => setSearch("organization", value)}
                  onCreate={handleCreateOrganization}
                >
                  {organizationOptions.map((organization) => {
                    const isSelected =
                      currentOrganization?.id === organization.id;

                    return (
                      <ScopeEntityRow
                        key={organization.id}
                        name={organization.name}
                        description={organization.description}
                        isSelected={isSelected}
                        onSelect={() => handleOrganizationSelect(organization.id)}
                        onEdit={() => openEditDialog("organization", organization)}
                      />
                    );
                  })}
                </ScopeDialogSection>

                <ScopeDialogSection
                  testId="scope-projects-section"
                  title={
                    currentOrganization
                      ? `Projects in ${currentOrganization.name}`
                      : "Projects"
                  }
                  icon={<FolderKanban className="h-4 w-4" />}
                  searchValue={searchBySelector.project}
                  searchPlaceholder="Search projects..."
                  showSearch={showProjectSearch}
                  emptyLabel={
                    currentOrganization
                      ? "No projects found"
                      : "Select an organization first"
                  }
                  createLabel="Create Project"
                  createDisabled={!currentOrganization}
                  onSearchChange={(value) => setSearch("project", value)}
                  onCreate={handleCreateProject}
                >
                  {currentOrganization
                    ? filteredProjects.map((project) => {
                        const isSelected = currentProject?.id === project.id;

                        return (
                          <ScopeEntityRow
                            key={project.id}
                            name={project.name}
                            description={project.description}
                            isSelected={isSelected}
                            ctaLabel={isSelected ? undefined : "Open"}
                            onSelect={() => handleProjectSelect(project.id)}
                            onEdit={() => openEditDialog("project", project)}
                          />
                        );
                      })
                    : null}
                </ScopeDialogSection>
              </div>
            </div>
          </div>
          </div>
        </ModalPortal>
      ) : null}

      {identityDialog ? (
        <EntityIdentityDialog
          mode={identityDialog.mode}
          entityLabel={`${
            identityDialog.entityType.charAt(0).toUpperCase() +
            identityDialog.entityType.slice(1)
          }`}
          initialName={identityDialog.mode === "edit" ? identityDialog.name : ""}
          initialDescription={
            identityDialog.mode === "edit"
              ? identityDialog.description || ""
              : ""
          }
          onClose={() => setIdentityDialog(null)}
          onSubmit={handleIdentitySubmit}
          onDeleteRequest={
            identityDialog.mode === "edit"
              ? openDeleteDialogForIdentity
              : undefined
          }
        />
      ) : null}

      {deleteDialog ? (
        <EntityDeleteDialog
          entityType={deleteDialog.entityType}
          entityLabel={deleteDialog.entityLabel}
          entityId={deleteDialog.id}
          entityName={deleteDialog.name}
          onClose={() => setDeleteDialog(null)}
          onDelete={handleDeleteEntity}
        />
      ) : null}

    </div>
  );
}
