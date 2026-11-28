import type { CSSProperties } from "react";

export type WorkspaceEntityThemeKey = "agent" | "skill" | "app" | "keys" | "mcp" | "playground" | "analytics" | "neutral";

type ColorFamily = "sky" | "blue" | "fuchsia" | "purple" | "violet" | "indigo" | "emerald" | "teal" | "orange" | "rose" | "pink" | "slate";

type ThemeConfig = {
  family: ColorFamily;
  gradientFamily: ColorFamily;
  selectedTo?: number;
};

const ENTITY_GRADIENT_STOPS = {
  defaultFrom: 100,
  defaultTo: 100,
  hoverFrom: 100,
  hoverTo: 300,
  selectedFrom: 500,
  selectedTo: 600,
  shadow: 200,
};

const createColorToken = (family: ColorFamily, stop: number) =>
  `var(--color-${family}-${stop})`;

const createEntityStyle = (
  family: ThemeConfig["family"],
  gradientFamily: ThemeConfig["gradientFamily"],
  selectedTo = ENTITY_GRADIENT_STOPS.selectedTo
) =>
  ({
    "--entity-50": createColorToken(family, 50),
    "--entity-100": createColorToken(family, 100),
    "--entity-200": createColorToken(family, 200),
    "--entity-300": createColorToken(family, 300),
    "--entity-400": createColorToken(family, 400),
    "--entity-500": createColorToken(family, 500),
    "--entity-600": createColorToken(family, 600),
    "--entity-700": createColorToken(family, 700),
    "--entity-default-from": createColorToken(
      family,
      ENTITY_GRADIENT_STOPS.defaultFrom
    ),
    "--entity-default-to": createColorToken(
      family,
      ENTITY_GRADIENT_STOPS.defaultTo
    ),
    "--entity-hover-from": createColorToken(
      family,
      ENTITY_GRADIENT_STOPS.hoverFrom
    ),
    "--entity-hover-to": createColorToken(
      family,
      ENTITY_GRADIENT_STOPS.hoverTo
    ),
    "--entity-selected-from": createColorToken(
      family,
      ENTITY_GRADIENT_STOPS.selectedFrom
    ),
    "--entity-selected-to": createColorToken(family, selectedTo),
    "--entity-gradient-from": createColorToken(family, 500),
    "--entity-gradient-to": createColorToken(gradientFamily, 600),
    "--entity-gradient-hover-from": createColorToken(family, 600),
    "--entity-gradient-hover-to": createColorToken(gradientFamily, 700),
    "--entity-border-subtle": createColorToken(family, 100),
    "--entity-border": createColorToken(family, 200),
    "--entity-border-strong": createColorToken(family, 300),
    "--entity-shadow-color": `color-mix(in srgb, ${createColorToken(family, ENTITY_GRADIENT_STOPS.shadow)} 80%, transparent)`,
  }) as CSSProperties;

const ENTITY_CONFIG: Record<WorkspaceEntityThemeKey, ThemeConfig> = {
  agent: {
    family: "fuchsia",
    gradientFamily: "purple",
  },
  skill: {
    family: "violet",
    gradientFamily: "indigo",
    selectedTo: 700,
  },
  app: {
    family: "sky",
    gradientFamily: "blue",
  },
  keys: {
    family: "rose",
    gradientFamily: "pink",
  },
  mcp: {
    family: "emerald",
    gradientFamily: "teal",
  },
  playground: {
    family: "orange",
    gradientFamily: "orange",
  },
  analytics: {
    family: "slate",
    gradientFamily: "slate",
  },
  // Pages that are not an entity workspace, such as Help and Account.
  neutral: {
    family: "slate",
    gradientFamily: "slate",
  },
};

const createThemeRecord = <TKey extends string>(
  config: Record<TKey, ThemeConfig>
): Record<TKey, ThemeConfig & { style: CSSProperties }> => {
  const result = {} as Record<TKey, ThemeConfig & { style: CSSProperties }>;

  for (const themeKey of Object.keys(config) as TKey[]) {
    const themeConfig = config[themeKey];

    result[themeKey] = {
      ...themeConfig,
      style: createEntityStyle(
        themeConfig.family,
        themeConfig.gradientFamily,
        themeConfig.selectedTo
      ),
    };
  }

  return result;
};

export const WORKSPACE_ENTITY_THEME = createThemeRecord(
  ENTITY_CONFIG
) as Record<WorkspaceEntityThemeKey, ThemeConfig & { style: CSSProperties }>;

export const WORKSPACE_ENTITY_HEADER_CLASS =
  "border-b border-[var(--entity-border-subtle)] bg-linear-to-r from-[var(--entity-50)] to-white";

export const WORKSPACE_ENTITY_ICON_SHELL_CLASS =
  "bg-linear-to-br from-[var(--entity-gradient-from)] to-[var(--entity-gradient-to)] text-white shadow-[0_8px_20px_var(--entity-shadow-color)]";

export const WORKSPACE_ENTITY_PRIMARY_BUTTON_CLASS =
  "bg-linear-to-br from-[var(--entity-gradient-from)] to-[var(--entity-gradient-to)] text-white hover:from-[var(--entity-gradient-hover-from)] hover:to-[var(--entity-gradient-hover-to)] shadow-[0_8px_20px_var(--entity-shadow-color)]";

export const WORKSPACE_ENTITY_SECONDARY_BUTTON_CLASS =
  "bg-white text-slate-700 border border-[var(--entity-border)] hover:bg-[var(--entity-50)] hover:border-[var(--entity-border-strong)] transition-all shadow-sm";

export const WORKSPACE_ENTITY_SECONDARY_ICON_CLASS =
  "text-[var(--entity-500)] fill-[var(--entity-500)]";

export const WORKSPACE_ENTITY_SECTION_ICON_CLASS = "text-[var(--entity-500)]";
