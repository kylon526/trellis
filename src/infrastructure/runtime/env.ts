type RuntimeEnvRequirement =
  | {
      kind: "single";
      name: string;
      description: string;
      validator?: (value: string) => string | null;
    }
  | {
      kind: "any";
      names: string[];
      description: string;
      validator?: (value: string) => string | null;
    };

export type RuntimeEnvCheck = {
  name: string;
  description: string;
  status: "ok" | "missing" | "invalid";
  detail: string;
};

export type RuntimeEnvValidation = {
  ok: boolean;
  checks: RuntimeEnvCheck[];
};

const SUPABASE_URL_DESCRIPTION =
  "Required for hosted Supabase auth and data API calls.";
const SUPABASE_ANON_KEY_DESCRIPTION =
  "Required for browser and server session-scoped Supabase clients.";
const DATABASE_URL_DESCRIPTION =
  "Required for LangGraph checkpoint persistence. In hosted deployments, use the Supabase pooler connection string rather than a direct db.<project-ref>.supabase.co host.";
const SERVICE_ROLE_KEY_DESCRIPTION =
  "Required for server-side release publication, credential dispatch, and scoped App runtime access.";
const OPENAI_API_KEY_DESCRIPTION =
  "Required for skill, agent, and help-model execution.";
const TYPESAFE_API_KEY_DESCRIPTION =
  "Required when a Skill Path Selector evaluates its routes with Jev.";

const RUNTIME_ENV_REQUIREMENTS: RuntimeEnvRequirement[] = [
  {
    kind: "single",
    name: "NEXT_PUBLIC_SUPABASE_URL",
    description: SUPABASE_URL_DESCRIPTION,
    validator: validateAbsoluteUrl,
  },
  {
    kind: "single",
    name: "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    description: SUPABASE_ANON_KEY_DESCRIPTION,
  },
  {
    kind: "any",
    names: ["DATABASE_URL", "DB_URL"],
    description: DATABASE_URL_DESCRIPTION,
    validator: validateCheckpointDatabaseUrl,
  },
  {
    kind: "single",
    name: "SUPABASE_SERVICE_ROLE_KEY",
    description: SERVICE_ROLE_KEY_DESCRIPTION,
  },
  {
    kind: "single",
    name: "OPENAI_API_KEY",
    description: OPENAI_API_KEY_DESCRIPTION,
  },
];

function readEnvValue(
  name: string,
  env: NodeJS.ProcessEnv = process.env
): string | null {
  const value = env[name]?.trim();
  return value ? value : null;
}

function validateAbsoluteUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    if (!parsed.protocol || !parsed.hostname) {
      return "must be a valid absolute URL.";
    }
    return null;
  } catch {
    return "must be a valid absolute URL.";
  }
}

function validateDatabaseUrl(value: string): string | null {
  const urlError = validateAbsoluteUrl(value);
  if (urlError) return urlError;

  try {
    const parsed = new URL(value);
    if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
      return "must use the postgres or postgresql protocol.";
    }
    return null;
  } catch {
    return "must be a valid postgres connection URL.";
  }
}

function isSupabaseDirectDatabaseHost(hostname: string): boolean {
  return /^db\.[a-z0-9]{20}\.supabase\.co$/i.test(hostname);
}

function validateCheckpointDatabaseUrl(value: string): string | null {
  const databaseUrlValidationMessage = validateDatabaseUrl(value);
  if (databaseUrlValidationMessage) {
    return databaseUrlValidationMessage;
  }

  if (process.env.NODE_ENV !== "production") {
    return null;
  }

  try {
    const parsed = new URL(value);

    if (isSupabaseDirectDatabaseHost(parsed.hostname)) {
      return "must use the Supabase pooler host in hosted deployments, not the direct db.<project-ref>.supabase.co hostname.";
    }

    return null;
  } catch {
    return "must be a valid postgres connection URL.";
  }
}

function evaluateRequirement(
  requirement: RuntimeEnvRequirement,
  env: NodeJS.ProcessEnv
): RuntimeEnvCheck {
  if (requirement.kind === "single") {
    const value = readEnvValue(requirement.name, env);

    if (!value) {
      return {
        name: requirement.name,
        description: requirement.description,
        status: "missing",
        detail: `${requirement.name} is missing.`,
      };
    }

    const validationMessage = requirement.validator?.(value) ?? null;
    if (validationMessage) {
      return {
        name: requirement.name,
        description: requirement.description,
        status: "invalid",
        detail: `${requirement.name} ${validationMessage}`,
      };
    }

    return {
      name: requirement.name,
      description: requirement.description,
      status: "ok",
      detail: `${requirement.name} is configured.`,
    };
  }

  const configuredName = requirement.names.find((name) => readEnvValue(name, env));
  if (!configuredName) {
    return {
      name: requirement.names.join(" | "),
      description: requirement.description,
      status: "missing",
      detail: `One of ${requirement.names.join(", ")} is required.`,
    };
  }

  const configuredValue = readEnvValue(configuredName, env);
  const validationMessage =
    configuredValue && requirement.validator
      ? requirement.validator(configuredValue)
      : null;

  if (validationMessage) {
    return {
      name: configuredName,
      description: requirement.description,
      status: "invalid",
      detail: `${configuredName} ${validationMessage}`,
    };
  }

  return {
    name: configuredName,
    description: requirement.description,
    status: "ok",
    detail: `${configuredName} is configured.`,
  };
}

function getRequiredEnvValue(name: string, description: string): string {
  const value = readEnvValue(name);
  if (!value) {
    throw new Error(
      `Missing required environment variable ${name}. ${description}`
    );
  }
  return value;
}

export function validateHostedRuntimeEnv(
  env: NodeJS.ProcessEnv = process.env
): RuntimeEnvValidation {
  const checks = RUNTIME_ENV_REQUIREMENTS.map((requirement) =>
    evaluateRequirement(requirement, env)
  );

  return {
    ok: checks.every((check) => check.status === "ok"),
    checks,
  };
}

export function getSupabasePublicEnv() {
  const url = getRequiredEnvValue(
    "NEXT_PUBLIC_SUPABASE_URL",
    SUPABASE_URL_DESCRIPTION
  );
  const urlValidationMessage = validateAbsoluteUrl(url);
  if (urlValidationMessage) {
    throw new Error(
      `Invalid NEXT_PUBLIC_SUPABASE_URL. NEXT_PUBLIC_SUPABASE_URL ${urlValidationMessage}`
    );
  }

  return {
    url,
    anonKey: getRequiredEnvValue(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      SUPABASE_ANON_KEY_DESCRIPTION
    ),
  };
}

export function getSupabaseAdminEnv() {
  const { url } = getSupabasePublicEnv();

  return {
    url,
    serviceRoleKey: getRequiredEnvValue(
      "SUPABASE_SERVICE_ROLE_KEY",
      SERVICE_ROLE_KEY_DESCRIPTION
    ),
  };
}

export function getCheckpointDatabaseUrl() {
  const connectionString =
    readEnvValue("DATABASE_URL") ?? readEnvValue("DB_URL");

  if (!connectionString) {
    throw new Error(
      `Missing required environment variable DATABASE_URL or DB_URL. ${DATABASE_URL_DESCRIPTION}`
    );
  }

  const validationMessage = validateCheckpointDatabaseUrl(connectionString);
  if (validationMessage) {
    throw new Error(
      `Invalid checkpoint database URL. DATABASE_URL/DB_URL ${validationMessage}`
    );
  }

  return connectionString;
}

/** Read at Path Selector dispatch only; it is not part of hosted readiness checks. */
export function getTypesafeApiKey() {
  return getRequiredEnvValue("TYPESAFE_API_KEY", TYPESAFE_API_KEY_DESCRIPTION);
}
