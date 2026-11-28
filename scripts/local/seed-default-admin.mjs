import nextEnv from "@next/env";
import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const { loadEnvConfig } = nextEnv;

loadEnvConfig(process.cwd());

const DEFAULT_LOCAL_ADMIN_EMAIL = "kylon.tyner@jessaminelabs.com";
const DEFAULT_SEEDED_ADMIN_PASSWORD = "tr3llis-admin";
const LOCAL_SUPABASE_HOSTS = new Set(["127.0.0.1", "localhost"]);

function readEnv(name) {
  return process.env[name]?.trim() || "";
}

function isLocalSupabaseUrl(value) {
  try {
    const url = new URL(value);
    return LOCAL_SUPABASE_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

function parseEnvOutput(output) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .reduce((env, line) => {
      const separatorIndex = line.indexOf("=");

      if (separatorIndex <= 0) {
        return env;
      }

      const key = line.slice(0, separatorIndex).trim();
      let value = line.slice(separatorIndex + 1).trim();

      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      env[key] = value;
      return env;
    }, {});
}

function resolveSupabaseConfig() {
  const envSupabaseUrl = readEnv("NEXT_PUBLIC_SUPABASE_URL");
  const envServiceRoleKey = readEnv("SUPABASE_SERVICE_ROLE_KEY");

  if (envSupabaseUrl && envServiceRoleKey && isLocalSupabaseUrl(envSupabaseUrl)) {
    return {
      supabaseUrl: envSupabaseUrl,
      serviceRoleKey: envServiceRoleKey,
      source: "environment",
    };
  }

  try {
    const output = execSync(
      "SUPABASE_TELEMETRY_DISABLED=1 npx supabase@2.120.0 status -o env",
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }
    );
    const statusEnv = parseEnvOutput(output);
    const statusSupabaseUrl = statusEnv.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
    const statusServiceRoleKey =
      statusEnv.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";

    if (
      statusSupabaseUrl &&
      statusServiceRoleKey &&
      isLocalSupabaseUrl(statusSupabaseUrl)
    ) {
      return {
        supabaseUrl: statusSupabaseUrl,
        serviceRoleKey: statusServiceRoleKey,
        source: "supabase-status",
      };
    }
  } catch {
    return null;
  }

  return null;
}

async function findExistingUser(supabase, email) {
  const pageSize = 200;

  for (let page = 1; page < 100; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: pageSize,
    });

    if (error) {
      throw error;
    }

    const existingUser = data.users.find((user) => user.email === email);
    if (existingUser) {
      return existingUser;
    }

    if (data.users.length < pageSize) {
      break;
    }
  }

  return null;
}

if (process.env.CI) {
  console.log("Skipping default local admin seed in CI.");
  process.exit(0);
}

const config = resolveSupabaseConfig();

if (!config) {
  console.log(
    "Skipping default local admin seed because no local Supabase configuration was found."
  );
  process.exit(0);
}

const supabase = createClient(config.supabaseUrl, config.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const existingUser = await findExistingUser(supabase, DEFAULT_LOCAL_ADMIN_EMAIL);

if (existingUser) {
  const { error } = await supabase.auth.admin.updateUserById(existingUser.id, {
    email: DEFAULT_LOCAL_ADMIN_EMAIL,
    password: DEFAULT_SEEDED_ADMIN_PASSWORD,
    email_confirm: true,
  });

  if (error) {
    throw error;
  }

  console.log(
    `Updated default local admin user: ${DEFAULT_LOCAL_ADMIN_EMAIL} (${config.source})`
  );
} else {
  const { error } = await supabase.auth.admin.createUser({
    email: DEFAULT_LOCAL_ADMIN_EMAIL,
    password: DEFAULT_SEEDED_ADMIN_PASSWORD,
    email_confirm: true,
  });

  if (error) {
    throw error;
  }

  console.log(
    `Created default local admin user: ${DEFAULT_LOCAL_ADMIN_EMAIL} (${config.source})`
  );
}
