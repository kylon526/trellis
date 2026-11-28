"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { BarChart3 } from "lucide-react";
import { useProject } from "@/src/features/platform";
import {
  CatalogLoading,
  CATALOG_TOOLBAR_CLASS,
  CATALOG_TOOLBAR_FIELD_CLASS,
  ResourceCatalogFrame,
} from "@/src/features/resources/ui";
import { safeLogActivity } from "@/src/infrastructure/activity-log";
import { createClient } from "@/src/infrastructure/supabase/client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type BreakdownValue = {
  amountUsd: number;
  runs: number;
};

type SourceBreakdownRow = {
  date: string;
  playground: BreakdownValue;
  help_chat: BreakdownValue;
  api: BreakdownValue;
};

type EntityBreakdownRow = {
  date: string;
  entities: Record<string, BreakdownValue>;
};

type AnalyticsData = {
  totalUsd: number;
  runCount: number;
  averageUsd: number;
  daily: Array<{ date: string; amountUsd: number; runs: number }>;
  chartBreakdowns: {
    bySource: SourceBreakdownRow[];
    byEntity: EntityBreakdownRow[];
    entityLabels: Record<string, string>;
  };
  entities: Record<string, Record<string, string>>;
};

type ChartMode =
  | "daily-bar"
  | "daily-line"
  | "stacked-source"
  | "stacked-entity"
  | "cumulative-line";
type ChartMetric = "amountUsd" | "runs";
type DailyRow = AnalyticsData["daily"][number];
type TooltipValue = number | string | ReadonlyArray<number | string>;

const entityTypes = [
  ["agent_run", "Agent"],
  ["skill_run", "Skill"],
  ["tool_run", "Tool"],
] as const;

const sourceSeries = [
  { key: "playground", label: "Playground", color: "#ea580c" },
  { key: "help_chat", label: "Help chat", color: "#0f766e" },
  { key: "api", label: "Direct API", color: "#7c3aed" },
] as const;

const entityColors = [
  "#2563eb",
  "#0f766e",
  "#7c3aed",
  "#d97706",
  "#be185d",
  "#059669",
] as const;

const money = (value: number) =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 4,
  }).format(value);

const TOOLBAR_LABEL_CLASS = "flex items-center gap-1.5 whitespace-nowrap text-pane-meta font-semibold text-slate-600";
const TOOLBAR_SELECT_CLASS = "min-w-36 px-2 font-normal disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400";
const TOOLTIP_CONTENT_STYLE = {
  borderRadius: 10,
  border: "1px solid #e2e8f0",
  background: "rgba(255,255,255,0.98)",
  boxShadow: "0 12px 32px -12px rgba(15, 23, 42, 0.28), 0 2px 6px rgba(15, 23, 42, 0.06)",
  fontSize: 13,
};

/** Bordered card with a compact title row, matching the workstation release and entry point cards. */
function AnalyticsSection({ title, description, actions, children }: {
  title: string; description: string; actions?: ReactNode; children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0 rounded-[10px] border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-100 px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className="text-pane-section font-[650] text-slate-900">{title}</h2>
          <p className="text-pane-meta text-slate-500">{description}</p>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

const sortRowsByDate = <T extends { date: string }>(rows: T[]) =>
  [...rows].sort((a, b) => a.date.localeCompare(b.date));

function AnalyticsChart({
  mode,
  metric,
  dailyRows,
  cumulativeRows,
  sourceRows,
  entityRows,
  entityLabels,
}: {
  mode: ChartMode;
  metric: ChartMetric;
  dailyRows: DailyRow[];
  cumulativeRows: Array<{ date: string; value: number }>;
  sourceRows: SourceBreakdownRow[];
  entityRows: EntityBreakdownRow[];
  entityLabels: Record<string, string>;
}) {
  const chartMetricLabel = metric === "amountUsd" ? "Cost" : "Runs";
  const chartMetricSuffix = metric === "amountUsd" ? "amountUsd" : "runs";
  const isCurrency = metric === "amountUsd";
  const chartStroke = "#1d4ed8";
  const chartFill = "rgba(37, 99, 235, 0.24)";
  const formatter = (value: TooltipValue | undefined) => {
    const numericValue = typeof value === "number" ? value : Number(value ?? 0);
    return isCurrency ? money(numericValue) : String(numericValue);
  };
  const yAxisWidth = isCurrency ? 96 : 44;

  if (mode === "daily-bar" || mode === "daily-line" || mode === "cumulative-line") {
    const rows = dailyRows.map((row) => ({
      date: row.date,
      value: row[metric],
    }));
    const renderedRows =
      mode === "cumulative-line"
        ? cumulativeRows
        : rows;

    return (
      <div className="h-80 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {mode === "daily-line" || mode === "cumulative-line" ? (
            <LineChart
              data={renderedRows}
              margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
            >
              <CartesianGrid stroke="#e2e8f0" strokeDasharray="4 4" />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={{ stroke: "#cbd5e1" }}
                tick={{ fill: "#64748b", fontSize: 12 }}
              />
              <YAxis
                tickLine={false}
                axisLine={{ stroke: "#cbd5e1" }}
                tick={{ fill: "#64748b", fontSize: 12 }}
                tickFormatter={formatter}
                width={yAxisWidth}
              />
              <Tooltip
                cursor={{ fill: "rgba(15, 23, 42, 0.04)" }}
                formatter={(value) => `${formatter(value)}${isCurrency ? "" : " runs"}`}
                labelStyle={{ color: "#0f172a", fontWeight: 600 }}
                contentStyle={TOOLTIP_CONTENT_STYLE}
              />
              <Line
                type="monotone"
                dataKey="value"
                name={chartMetricLabel}
                stroke={chartStroke}
                strokeWidth={2.5}
                dot={{ r: 3, fill: "#fff", stroke: chartStroke, strokeWidth: 2 }}
                activeDot={{ r: 5 }}
              />
            </LineChart>
          ) : (
            <BarChart data={renderedRows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#e2e8f0" strokeDasharray="4 4" />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={{ stroke: "#cbd5e1" }}
                tick={{ fill: "#64748b", fontSize: 12 }}
              />
              <YAxis
                tickLine={false}
                axisLine={{ stroke: "#cbd5e1" }}
                tick={{ fill: "#64748b", fontSize: 12 }}
                tickFormatter={formatter}
                width={yAxisWidth}
              />
              <Tooltip
                cursor={{ fill: "rgba(15, 23, 42, 0.04)" }}
                formatter={(value) => `${formatter(value)}${isCurrency ? "" : " runs"}`}
                labelStyle={{ color: "#0f172a", fontWeight: 600 }}
                contentStyle={TOOLTIP_CONTENT_STYLE}
              />
              <Bar
                dataKey="value"
                name={chartMetricLabel}
                fill={chartFill}
                stroke={chartStroke}
                strokeWidth={1}
                radius={[0, 0, 0, 0]}
                barSize={32}
              />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    );
  }

  const stackedRows =
    mode === "stacked-source"
      ? sourceRows : entityRows;
  const series =
    mode === "stacked-source"
      ? sourceSeries : Object.entries(entityLabels).map(([key, label], index) => ({
            key,
            label,
            color: entityColors[index % entityColors.length],
          }));

  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart<
          SourceBreakdownRow | EntityBreakdownRow
        >
          data={stackedRows}
          margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
        >
          <CartesianGrid stroke="#e2e8f0" strokeDasharray="4 4" />
          <XAxis
            dataKey="date"
            tickLine={false}
            axisLine={{ stroke: "#cbd5e1" }}
            tick={{ fill: "#64748b", fontSize: 12 }}
          />
          <YAxis
            tickLine={false}
            axisLine={{ stroke: "#cbd5e1" }}
            tick={{ fill: "#64748b", fontSize: 12 }}
            tickFormatter={formatter}
            width={yAxisWidth}
          />
          <Tooltip
            cursor={{ fill: "rgba(15, 23, 42, 0.04)" }}
            formatter={(value, name) => [
              `${formatter(value)}${isCurrency ? "" : " runs"}`,
              name ?? "",
            ]}
            labelStyle={{ color: "#0f172a", fontWeight: 600 }}
            contentStyle={TOOLTIP_CONTENT_STYLE}
          />
          <Legend wrapperStyle={{ fontSize: 13 }} />
          {series.map((item) => (
            <Bar
              key={item.key}
              stackId="daily"
              dataKey={`${mode === "stacked-entity" ? "entities." : ""}${item.key}.${chartMetricSuffix}`}
              name={item.label}
              fill={item.color}
              fillOpacity={0.92}
              radius={[0, 0, 0, 0]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ProjectAnalytics() {
  const { currentProject } = useProject();
  const [supabase] = useState(() => createClient());
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState({
    source: "all",
    scopeType: "all",
    entityId: "all",
  });
  const [chartMode, setChartMode] = useState<ChartMode>("daily-bar");
  const [chartMetric, setChartMetric] = useState<ChartMetric>("amountUsd");
  const isEntityTypeDisabled =
    filters.source === "help_chat";

  useEffect(() => {
    if (!currentProject?.id) return;

    const controller = new AbortController();
    const query = new URLSearchParams({
      ...filters,
    });
    const logAnalyticsError = (details: Record<string, unknown>) => {
      void safeLogActivity(supabase, {
        projectId: currentProject.id,
        entityType: "project",
        entityId: currentProject.id,
        action: "analytics.fetch.failed",
        status: "failed",
        error: { filters, ...details },
      });
    };
    fetch(`/api/projects/${currentProject.id}/analytics?${query}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        if (!response.ok) {
          const message = payload?.error || `Request failed (${response.status})`;
          const serverError = new Error(message);
          serverError.name = "AnalyticsApiError";
          Object.assign(serverError, { status: response.status });
          throw serverError;
        }
        return payload as AnalyticsData;
      })
      .then((payload) => {
        setError(null);
        setData(payload);
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          requestError instanceof Error
            ? requestError.message
            : "Unable to load analytics data.";
        const isServerError =
          requestError instanceof Error && requestError.name === "AnalyticsApiError";
        const status =
          isServerError && "status" in requestError
            ? requestError.status
            : undefined;
        console.error(isServerError ? "Analytics API error" : "Failed to load analytics data", {
          ...(status ? { status } : {}),
          message,
          error: requestError,
        });
        logAnalyticsError({
          source: isServerError ? "server" : "network",
          ...(status ? { status } : {}),
          message,
        });
        setError(message);
      });

    return () => controller.abort();
  }, [currentProject?.id, filters, supabase]);

  const setFilter = (key: keyof typeof filters, value: string) =>
    setFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === "scopeType") next.entityId = "all";
      if (key === "source" && value !== "playground") {
        next.scopeType = "all";
        next.entityId = "all";
      }
      return next;
    });

  const entities = data?.entities[filters.scopeType] || {};
  const dailyRows = useMemo(
    () => sortRowsByDate(data?.daily || []),
    [data?.daily]
  );
  const cumulativeRows = useMemo(() => {
    return dailyRows.reduce<Array<{ date: string; value: number }>>(
      (rows, row) => {
        const previousValue = rows.at(-1)?.value || 0;
        return [
          ...rows,
          {
            date: row.date,
            value: previousValue + row[chartMetric],
          },
        ];
      },
      []
    );
  }, [chartMetric, dailyRows]);
  const sourceRows = useMemo(
    () => sortRowsByDate(data?.chartBreakdowns?.bySource || []),
    [data?.chartBreakdowns?.bySource]
  );
  const entityRows = useMemo(
    () => sortRowsByDate(data?.chartBreakdowns?.byEntity || []),
    [data?.chartBreakdowns?.byEntity]
  );
  const averageCostPerDay = dailyRows.length
    ? dailyRows.reduce((sum, day) => sum + day.amountUsd, 0) / dailyRows.length
    : 0;
  const chartDescription = {
    "stacked-source": "Stacked daily spend by source.",
    "stacked-entity": "Stacked daily spend by entity.",
    "cumulative-line": "Cumulative.",
    "daily-line": "Daily totals shown as a line chart.",
    "daily-bar": "Daily totals shown as a bar chart.",
  }[chartMode];

  if (!currentProject) return null;

  const toolbar = (
    <div className={CATALOG_TOOLBAR_CLASS}>
      <label className={TOOLBAR_LABEL_CLASS}>
        Source
        <select
          value={filters.source}
          onChange={(event) => setFilter("source", event.target.value)}
          className={`${CATALOG_TOOLBAR_FIELD_CLASS} ${TOOLBAR_SELECT_CLASS}`}
        >
          <option value="all">All sources</option>
          <option value="playground">Playground</option>
          <option value="help_chat">Help chat</option>
          <option value="api">Direct API</option>
        </select>
      </label>
      <label className={TOOLBAR_LABEL_CLASS}>
        Entity type
        <select
          value={filters.scopeType}
          onChange={(event) => setFilter("scopeType", event.target.value)}
          disabled={isEntityTypeDisabled}
          className={`${CATALOG_TOOLBAR_FIELD_CLASS} ${TOOLBAR_SELECT_CLASS}`}
        >
          <option value="all">All entities</option>
          {entityTypes.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className={TOOLBAR_LABEL_CLASS}>
        Specific entity
        <select
          value={filters.entityId}
          disabled={filters.scopeType === "all"}
          onChange={(event) => setFilter("entityId", event.target.value)}
          className={`${CATALOG_TOOLBAR_FIELD_CLASS} ${TOOLBAR_SELECT_CLASS}`}
        >
          <option value="all">
            All {filters.scopeType === "all" ? "entities" : "matching entities"}
          </option>
          {Object.entries(entities).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  return (
    <ResourceCatalogFrame
      testId="analytics-page"
      theme="analytics"
      icon={<BarChart3 />}
      title="Analytics"
      action={null}
      toolbar={toolbar}
    >
      {error ? (
        <p role="alert" className="m-3.5 rounded-[10px] border border-red-200 bg-red-50 p-4 text-pane-body text-red-800">
          Unable to load analytics data: {error}
        </p>
      ) : data ? (
        <div className="mx-auto grid w-full max-w-[1080px] gap-5 px-6 pb-12 pt-5 max-sm:px-3.5 max-sm:pb-8 max-sm:pt-3">
          <dl className="m-0 grid gap-px overflow-hidden rounded-[10px] border border-slate-200 bg-slate-100 shadow-[0_1px_2px_rgba(15,23,42,.04)] sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Total cost", money(data.totalUsd || 0)],
              ["Average cost per run", money(data.averageUsd || 0)],
              ["Average cost per day", money(averageCostPerDay)],
              ["Runs", String(data.runCount || 0)],
            ].map(([label, value]) => (
              <div key={label} className="bg-white px-4 py-3.5">
                <dt className="text-pane-meta text-slate-500">{label}</dt>
                <dd className="m-0 mt-1 text-pane-title font-[650] tabular-nums text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>

          <AnalyticsSection title="Cost per day" description="Daily totals for the selected filters.">
            {dailyRows.length ? (
              <div className="app-scrollbar overflow-x-auto">
                <table className="w-full text-left text-pane-body">
                  <thead className="border-b border-slate-200">
                    <tr className="text-pane-caption font-semibold uppercase tracking-[.04em] text-slate-400">
                      <th className="px-4 py-2 font-semibold">Date</th>
                      <th className="px-4 py-2 font-semibold">Runs</th>
                      <th className="px-4 py-2 text-right font-semibold">Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dailyRows.map((day) => (
                      <tr key={day.date}>
                        <td className="px-4 py-2 text-slate-700">{day.date}</td>
                        <td className="px-4 py-2 tabular-nums text-slate-500">{day.runs}</td>
                        <td className="px-4 py-2 text-right font-medium tabular-nums text-slate-900">
                          {money(day.amountUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="m-4 rounded-[10px] border border-dashed border-slate-300 px-6 py-8 text-center text-pane-body text-slate-500">
                No cost events match these filters.
              </p>
            )}
          </AnalyticsSection>

          <AnalyticsSection
            title="Chart view"
            description={chartDescription}
            actions={
              <>
                <label className={TOOLBAR_LABEL_CLASS}>
                  Chart type
                  <select
                    value={chartMode}
                    onChange={(event) =>
                      setChartMode(event.target.value as ChartMode)
                    }
                    className={`${CATALOG_TOOLBAR_FIELD_CLASS} ${TOOLBAR_SELECT_CLASS}`}
                  >
                    <option value="daily-bar">Daily bar</option>
                    <option value="daily-line">Daily line</option>
                    <option value="stacked-source">Stacked by source</option>
                    <option value="stacked-entity">Stacked by entity</option>
                    <option value="cumulative-line">Cumulative</option>
                  </select>
                </label>
                <label className={TOOLBAR_LABEL_CLASS}>
                  Measure
                  <select
                    value={chartMetric}
                    onChange={(event) =>
                      setChartMetric(event.target.value as ChartMetric)
                    }
                    className={`${CATALOG_TOOLBAR_FIELD_CLASS} ${TOOLBAR_SELECT_CLASS}`}
                  >
                    <option value="amountUsd">Cost</option>
                    <option value="runs">Runs</option>
                  </select>
                </label>
              </>
            }
          >
            <div className="p-4">
              <AnalyticsChart
                mode={chartMode}
                metric={chartMetric}
                dailyRows={dailyRows}
                cumulativeRows={cumulativeRows}
                sourceRows={sourceRows}
                entityRows={entityRows}
                entityLabels={data.chartBreakdowns.entityLabels}
              />
            </div>
          </AnalyticsSection>
        </div>
      ) : (
        <CatalogLoading label="Loading cost data…" />
      )}
    </ResourceCatalogFrame>
  );
}
