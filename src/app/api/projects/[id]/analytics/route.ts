import { NextResponse } from "next/server";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";

type Session = {
  id: string;
  created_at: string;
  metadata_json: { simulation?: boolean } | null;
  root_action_type: string;
  root_action_label: string;
};

type Scope = {
  id: string;
  session_id: string;
  parent_scope_id: string | null;
  scope_type: string;
  entity_id: string;
  display_name: string;
};

type CostEvent = { session_id: string; scope_id: string; amount_usd: number | string };

type DailyTotals = {
  amountUsd: number;
  runs: number;
};

type BreakdownValue = {
  amountUsd: number;
  runs: number;
};

const SOURCE_KEYS = ["playground", "help_chat", "api"] as const;
const ENTITY_TYPE_LABELS = {
  agent_run: "Agent Run",
  skill_run: "Skill Run",
  tool_run: "Tool Run",
} as const;
const PAGE_SIZE = 1000;

type SourceKey = (typeof SOURCE_KEYS)[number];

type DailyBreakdown = {
  amountUsd: number;
  runs: number;
  source: Record<SourceKey, BreakdownValue>;
  entities: Record<string, BreakdownValue>;
};

const createBreakdownMap = <T extends string>(keys: readonly T[]) =>
  Object.fromEntries(
    keys.map((key) => [key, { amountUsd: 0, runs: 0 }])
  ) as Record<T, BreakdownValue>;

const fetchAll = async <T>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: unknown | null }>
) => {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return { data: rows, error: null };
  }
};

const sourceFor = (session: Session): SourceKey =>
  session.root_action_type === "help_chat" ? "help_chat"
    : session.metadata_json?.simulation ? "playground" : "api";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthenticatedSupabase();
  if ("response" in auth) return auth.response;

  const { id: projectId } = await params;
  const { data: project, error: projectError } = await auth.supabase
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .maybeSingle();

  if (projectError || !project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const source = url.searchParams.get("source") || "all";
  const scopeType = url.searchParams.get("scopeType") || "all";
  const entityId = url.searchParams.get("entityId") || "all";
  const admin = createAdminClient();

  const sessionsResult = await fetchAll<Session>((from, to) =>
    admin
      .from("execution_sessions")
      .select("id, created_at, metadata_json, root_action_type, root_action_label")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .range(from, to)
  );
  if (sessionsResult.error) {
    return NextResponse.json({ error: "Failed to load analytics" }, { status: 500 });
  }

  const sessions = (sessionsResult.data || []) as Session[];
  const sessionIds = sessions.map((session) => session.id);
  const [scopesResult, eventsResult] = sessionIds.length
    ? await Promise.all([
        fetchAll<Scope>((from, to) =>
          admin
            .from("execution_scopes")
            .select("id, session_id, parent_scope_id, scope_type, entity_id, display_name")
            .in("session_id", sessionIds)
            .range(from, to)
        ),
        fetchAll<CostEvent>((from, to) =>
          admin
            .from("cost_events")
            .select("session_id, scope_id, amount_usd")
            .in("session_id", sessionIds)
            .range(from, to)
        ),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];

  if (scopesResult.error || eventsResult.error) {
    return NextResponse.json({ error: "Failed to load analytics" }, { status: 500 });
  }

  const scopes = (scopesResult.data || []) as Scope[];
  const events = (eventsResult.data || []) as CostEvent[];
  const sessionsById = new Map(sessions.map((session) => [session.id, session]));
  const scopesById = new Map(scopes.map((scope) => [scope.id, scope]));
  const entityLabels = new Map<string, string>();
  const scopesBySession = new Map<string, Scope[]>();
  const children = new Map<string, string[]>();
  for (const scope of scopes) {
    scopesBySession.set(scope.session_id, [
      ...(scopesBySession.get(scope.session_id) || []),
      scope,
    ]);
    if (scope.parent_scope_id) {
      children.set(scope.parent_scope_id, [
        ...(children.get(scope.parent_scope_id) || []),
        scope.id,
      ]);
    }
  }

  const eventTotals = new Map<string, number>();
  const scopeIdsForSession = (sessionId: string) => {
    if (scopeType === "all") return null;
    const ids = new Set(
      (scopesBySession.get(sessionId) || [])
        .filter((scope) => scope.scope_type === scopeType && (entityId === "all" || scope.entity_id === entityId))
        .map((scope) => scope.id)
    );
    const queue = [...ids];
    while (queue.length) {
      const childIds = children.get(queue.pop()!) || [];
      for (const childId of childIds) {
        if (!ids.has(childId)) {
          ids.add(childId);
          queue.push(childId);
        }
      }
    }
    return ids;
  };
  for (const event of events) {
    const allowedScopeIds = scopeIdsForSession(event.session_id);
    if (allowedScopeIds && !allowedScopeIds.has(event.scope_id)) continue;
    eventTotals.set(event.session_id, (eventTotals.get(event.session_id) || 0) + Number(event.amount_usd || 0));
  }

  const matchingSessions = sessions.filter((session) => {
    const sessionSource = sourceFor(session);
    if (source !== "all" && sessionSource !== source) return false;
    if (scopeType === "all") return true;
    return (scopesBySession.get(session.id) || []).some(
      (scope) =>
        scope.scope_type === scopeType &&
        (entityId === "all" || scope.entity_id === entityId)
    );
  });

  const runs = matchingSessions.map((session) => ({
    id: session.id,
    label: session.root_action_label,
    createdAt: session.created_at,
    source: sourceFor(session),
    amountUsd: eventTotals.get(session.id) || 0,
  }));
  const totalUsd = runs.reduce((sum, run) => sum + run.amountUsd, 0);
  const daily = new Map<string, DailyTotals>();
  const dailyBreakdowns = new Map<string, DailyBreakdown>();
  for (const run of runs) {
    const day = run.createdAt.slice(0, 10);
    const current = daily.get(day) || { amountUsd: 0, runs: 0 };
    current.amountUsd += run.amountUsd;
    current.runs += 1;
    daily.set(day, current);

    const currentBreakdown = dailyBreakdowns.get(day) || {
      amountUsd: 0,
      runs: 0,
      source: createBreakdownMap(SOURCE_KEYS),
      entities: {},
    };
    const sourceKey = run.source as SourceKey;
    currentBreakdown.amountUsd += run.amountUsd;
    currentBreakdown.runs += 1;
    currentBreakdown.source[sourceKey].amountUsd += run.amountUsd;
    currentBreakdown.source[sourceKey].runs += 1;
    dailyBreakdowns.set(day, currentBreakdown);
  }

  const matchingSessionIds = new Set(matchingSessions.map((session) => session.id));
  const entitySessionKeys = new Set<string>();
  for (const event of events) {
    if (!matchingSessionIds.has(event.session_id)) continue;
    const allowedScopeIds = scopeIdsForSession(event.session_id);
    if (allowedScopeIds && !allowedScopeIds.has(event.scope_id)) continue;

    const scope = scopesById.get(event.scope_id);
    const session = sessionsById.get(event.session_id);
    if (!scope) continue;
    if (!session) continue;
    const entityKey = `${scope.scope_type}:${scope.entity_id}`;
    const currentBreakdown = dailyBreakdowns.get(session.created_at.slice(0, 10));
    if (!currentBreakdown) continue;

    const entityValue = currentBreakdown.entities[entityKey] || {
      amountUsd: 0,
      runs: 0,
    };
    entityValue.amountUsd += Number(event.amount_usd || 0);
    const sessionKey = `${entityKey}:${event.session_id}`;
    if (!entitySessionKeys.has(sessionKey)) {
      entitySessionKeys.add(sessionKey);
      entityValue.runs += 1;
    }
    currentBreakdown.entities[entityKey] = entityValue;
    const typeLabel =
      ENTITY_TYPE_LABELS[scope.scope_type as keyof typeof ENTITY_TYPE_LABELS] ||
      scope.scope_type.replaceAll("_", " ");
    entityLabels.set(entityKey, `${typeLabel} · ${scope.display_name}`);
  }

  const entities = Object.fromEntries(
    ["agent_run", "skill_run", "tool_run"].map((type) => [
      type,
      scopes
        .filter((scope) => scope.scope_type === type)
        .reduce<Record<string, string>>((result, scope) => {
          result[scope.entity_id] = scope.display_name;
          return result;
        }, {}),
    ])
  );

  return NextResponse.json({
    totalUsd,
    runCount: runs.length,
    averageUsd: runs.length ? totalUsd / runs.length : 0,
    daily: Array.from(daily, ([date, values]) => ({ date, ...values })).sort(
      (a, b) => b.date.localeCompare(a.date)
    ),
    chartBreakdowns: {
      bySource: Array.from(dailyBreakdowns, ([date, values]) => ({
        date,
        ...values.source,
      })).sort((a, b) => b.date.localeCompare(a.date)),
      byEntity: Array.from(dailyBreakdowns, ([date, values]) => ({
        date,
        entities: values.entities,
      })).sort((a, b) => b.date.localeCompare(a.date)),
      entityLabels: Object.fromEntries(entityLabels),
    },
    entities,
  });
}
