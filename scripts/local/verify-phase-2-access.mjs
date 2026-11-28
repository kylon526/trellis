import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const DEFAULT_LOCAL_ADMIN_EMAIL = "kylon.tyner@jessaminelabs.com";
const DEFAULT_LOCAL_ADMIN_PASSWORD = "tr3llis-admin";
const SECOND_USER_EMAIL = "rls-second@example.com";
const SECOND_USER_PASSWORD = "tr3llis-second";

function parseDotenv(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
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

async function ensureUser(supabase, email, password) {
  const existingUser = await findExistingUser(supabase, email);

  if (existingUser) {
    const { error } = await supabase.auth.admin.updateUserById(
      existingUser.id,
      {
        email,
        password,
        email_confirm: true,
      }
    );

    if (error) {
      throw error;
    }

    return existingUser;
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (error || !data.user) {
    throw error ?? new Error(`Failed to create ${email}.`);
  }

  return data.user;
}

const env = parseDotenv(fs.readFileSync(".env.local", "utf8"));
const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !anonKey || !serviceRoleKey) {
  throw new Error("Missing Supabase values in .env.local.");
}

const adminClient = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

await ensureUser(
  adminClient,
  DEFAULT_LOCAL_ADMIN_EMAIL,
  DEFAULT_LOCAL_ADMIN_PASSWORD
);
await ensureUser(adminClient, SECOND_USER_EMAIL, SECOND_USER_PASSWORD);

const ownerClient = createClient(supabaseUrl, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const secondClient = createClient(supabaseUrl, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anonClient = createClient(supabaseUrl, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ownerAuth = await ownerClient.auth.signInWithPassword({
  email: DEFAULT_LOCAL_ADMIN_EMAIL,
  password: DEFAULT_LOCAL_ADMIN_PASSWORD,
});
if (ownerAuth.error || !ownerAuth.data.user) {
  throw ownerAuth.error ?? new Error("Owner sign-in failed.");
}

const secondAuth = await secondClient.auth.signInWithPassword({
  email: SECOND_USER_EMAIL,
  password: SECOND_USER_PASSWORD,
});
if (secondAuth.error || !secondAuth.data.user) {
  throw secondAuth.error ?? new Error("Second sign-in failed.");
}

const verificationId = Date.now().toString();

const ownerInsert = await ownerClient
  .from("organizations")
  .insert({
    name: `Phase 2 Org ${verificationId}`,
    description: "Phase 2 verification organization",
  })
  .select("id, owner_user_id")
  .single();

if (ownerInsert.error || !ownerInsert.data) {
  throw ownerInsert.error ?? new Error("Organization insert failed.");
}

if (ownerInsert.data.owner_user_id !== ownerAuth.data.user.id) {
  throw new Error("Organization owner_user_id did not default to the caller.");
}

const nullOwnerAttempt = await adminClient.from("organizations").insert({
  name: `Phase 2 Null Owner ${verificationId}`,
  owner_user_id: null,
});

if (!nullOwnerAttempt.error) {
  throw new Error("Null owner insert unexpectedly succeeded.");
}

const projectInsert = await ownerClient
  .from("projects")
  .insert({
    organization_id: ownerInsert.data.id,
    name: `Phase 2 Project ${verificationId}`,
    description: "Phase 2 verification project",
  })
  .select("id")
  .single();

if (projectInsert.error || !projectInsert.data) {
  throw projectInsert.error ?? new Error("Project insert failed.");
}

const secondOrgQuery = await secondClient
  .from("organizations")
  .select("id")
  .eq("id", ownerInsert.data.id);
if (secondOrgQuery.error) {
  throw secondOrgQuery.error;
}
if ((secondOrgQuery.data ?? []).length !== 0) {
  throw new Error("Second user unexpectedly read the first user organization.");
}

const secondProjectInsert = await secondClient.from("projects").insert({
  organization_id: ownerInsert.data.id,
  name: `Forbidden Project ${verificationId}`,
});
if (!secondProjectInsert.error) {
  throw new Error("Second user unexpectedly inserted into another organization.");
}

const exportPath = `${ownerAuth.data.user.id}/${projectInsert.data.id}/phase2-${verificationId}.txt`;
const exportUpload = await ownerClient.storage
  .from("agent-outputs")
  .upload(exportPath, Buffer.from("phase 2 verification", "utf8"), {
    contentType: "text/plain",
  });
if (exportUpload.error) {
  throw new Error(`Owner storage upload failed: ${exportUpload.error.message}`);
}

const exportSignedUrl = await ownerClient.storage
  .from("agent-outputs")
  .createSignedUrl(exportPath, 300);
if (exportSignedUrl.error || !exportSignedUrl.data?.signedUrl) {
  throw new Error(
    `Owner signed URL creation failed: ${exportSignedUrl.error?.message || "missing URL"}`
  );
}

const secondSignedUrl = await secondClient.storage
  .from("agent-outputs")
  .createSignedUrl(exportPath, 300);
if (!secondSignedUrl.error) {
  throw new Error("Second user unexpectedly created a signed URL for another user's export.");
}

const secondUpload = await secondClient.storage
  .from("agent-outputs")
  .upload(exportPath, Buffer.from("forbidden", "utf8"), {
    contentType: "text/plain",
  });
if (!secondUpload.error) {
  throw new Error("Second user unexpectedly uploaded into another user's export scope.");
}

const anonOrgQuery = await anonClient.from("organizations").select("id").limit(1);
if (!anonOrgQuery.error) {
  throw new Error("Anon unexpectedly queried organizations.");
}

console.log(
  JSON.stringify(
    {
      ownerUserId: ownerAuth.data.user.id,
      secondUserId: secondAuth.data.user.id,
      organizationId: ownerInsert.data.id,
      projectId: projectInsert.data.id,
      nullOwnerInsertError: nullOwnerAttempt.error.message,
      secondProjectInsertError: secondProjectInsert.error.message,
      secondSignedUrlError: secondSignedUrl.error.message,
      secondUploadError: secondUpload.error.message,
      anonQueryError: anonOrgQuery.error.message,
    },
    null,
    2
  )
);
