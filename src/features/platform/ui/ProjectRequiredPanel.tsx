"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { AppButton } from "@/src/components/ui/AppButton";
import { useProject } from "../context/ProjectContext";
import { EntityIdentityDialog } from "./EntityIdentityDialog";
import { buildProjectHref } from "../navigation";

type ProjectRequiredTone = "amber" | "emerald" | "fuchsia" | "violet" | "sky" | "orange" | "rose";

type ProjectRequiredVariant = "page" | "editor";
type RequiredScope = "organization" | "project";

interface ProjectRequiredPanelProps {
  tone: ProjectRequiredTone;
  variant?: ProjectRequiredVariant;
  className?: string;
  title?: string;
  description?: string;
  resourceLabel?: string;
}

const toneMap: Record<
  ProjectRequiredTone,
  {
    border: string;
    bg: string;
    iconBorder: string;
    iconText: string;
    labelText: string;
  }
> = {
  amber: {
    border: "border-amber-200",
    bg: "bg-amber-50/80",
    iconBorder: "border-amber-200",
    iconText: "text-amber-600",
    labelText: "text-amber-700",
  },
  emerald: {
    border: "border-emerald-200",
    bg: "bg-emerald-50/80",
    iconBorder: "border-emerald-200",
    iconText: "text-emerald-600",
    labelText: "text-emerald-700",
  },
  fuchsia: {
    border: "border-fuchsia-200",
    bg: "bg-fuchsia-50/80",
    iconBorder: "border-fuchsia-200",
    iconText: "text-fuchsia-600",
    labelText: "text-fuchsia-700",
  },
  violet: {
    border: "border-violet-200",
    bg: "bg-violet-50/80",
    iconBorder: "border-violet-200",
    iconText: "text-violet-600",
    labelText: "text-violet-700",
  },
  sky: {
    border: "border-sky-200",
    bg: "bg-sky-50/80",
    iconBorder: "border-sky-200",
    iconText: "text-sky-600",
    labelText: "text-sky-700",
  },
  orange: {
    border: "border-orange-200",
    bg: "bg-orange-50/80",
    iconBorder: "border-orange-200",
    iconText: "text-orange-600",
    labelText: "text-orange-700",
  },
  rose: {
    border: "border-rose-200",
    bg: "bg-rose-50/80",
    iconBorder: "border-rose-200",
    iconText: "text-rose-600",
    labelText: "text-rose-700",
  },
};

const scopeLabelMap: Record<RequiredScope, string> = {
  organization: "Organization",
  project: "Project",
};

const scopeArticleMap: Record<RequiredScope, string> = {
  organization: "an",
  project: "a",
};

export function ProjectRequiredPanel({
  tone,
  variant = "page",
  className = "",
  title,
  description,
  resourceLabel,
}: ProjectRequiredPanelProps) {
  const router = useRouter();
  const theme = toneMap[tone];
  const {
    currentOrganization,
    createOrganization,
    createProject,
  } = useProject();
  const [isCreatingEntity, setIsCreatingEntity] = useState(false);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);

  const requiredScope: RequiredScope = !currentOrganization
    ? "organization"
    : "project";
  const requiredScopeLabel = scopeLabelMap[requiredScope];
  const canCreateEntity =
    requiredScope === "organization" || !!currentOrganization?.id;
  const normalizedResourceLabel = resourceLabel?.trim();

  const generatedTitle =
    title ||
    (normalizedResourceLabel
      ? `Select or create ${scopeArticleMap[requiredScope]} ${requiredScope} before working with ${normalizedResourceLabel}.`
      : `Select or create ${scopeArticleMap[requiredScope]} ${requiredScope} to continue.`);

  const generatedDescription =
    description ||
    (requiredScope === "organization"
      ? "Projects are organized under an organization. Create or select an organization from the scope selector to continue."
      : "This area is project-scoped. Choose an existing project from the scope selector, or create a new project in the current organization to continue.");

  const buttonLabel =
    requiredScope === "organization" ? "Create Organization" : "Create Project";

  const handleCreateEntity = async () => {
    if (!canCreateEntity || isCreatingEntity) {
      return;
    }
    setIsCreateDialogOpen(true);
  };

  return (
    <div
      className={`rounded-[10px] border ${
        variant === "editor" ? "m-3.5 p-5" : "p-4"
      } ${theme.border} ${theme.bg} ${className}`}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-[8px] border bg-white ${theme.iconBorder} ${theme.iconText}`}
        >
          <AlertTriangle className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className={`text-pane-caption font-semibold uppercase tracking-[.04em] ${theme.labelText}`}>
            {requiredScopeLabel} Required
          </p>
          <h2 className="mt-0.5 text-pane-section font-[650] text-slate-900">{generatedTitle}</h2>
          <p className="mt-1 max-w-prose text-pane-body leading-normal text-slate-600">
            {generatedDescription}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <AppButton
              onClick={handleCreateEntity}
              disabled={!canCreateEntity || isCreatingEntity}
              title={
                requiredScope === "organization"
                  ? "Create organization"
                  : currentOrganization
                    ? `Create project in ${currentOrganization.name}`
                    : "Select an organization before creating a project."
              }
              tone="secondary"
            >
              {isCreatingEntity ? "Creating..." : buttonLabel}
            </AppButton>
            <p className="text-pane-meta text-slate-500">
              {requiredScope === "organization"
                ? "Create an organization to start building your hierarchy."
                : currentOrganization
                  ? `New project will be created in ${currentOrganization.name}.`
                  : "Select an organization before creating a project."}
            </p>
          </div>
        </div>
      </div>
      {isCreateDialogOpen ? (
        <EntityIdentityDialog
          mode="create"
          entityLabel={requiredScopeLabel}
          onClose={() => setIsCreateDialogOpen(false)}
          onSubmit={async (name, description) => {
            try {
              setIsCreatingEntity(true);

              if (requiredScope === "organization") {
                await createOrganization(name, description);
              } else {
                const project = await createProject(name, currentOrganization?.id, description);
                router.push(buildProjectHref(project.id));
              }
            } finally {
              setIsCreatingEntity(false);
            }
          }}
        />
      ) : null}
    </div>
  );
}
