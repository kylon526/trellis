"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { createClient } from "@/src/infrastructure/supabase/client";
import { useToast } from "@/src/components/layout/Toast";
import { AppButton } from "@/src/components/ui/AppButton";
import {
  CATALOG_ICON_TILE_CLASS,
  ConfigSection,
  CONFIG_LABEL_CLASS,
  CONFIG_PAGE_CLASS,
  configControlClass,
  ReadOnlyField,
  WorkspaceFrame,
  WORKSTATION_GHOST_BUTTON_CLASS,
} from "@/src/features/resources/ui";

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Failed to update password.";
}

async function reportAuthActivity(action: string) {
  await fetch("/api/activity", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  }).catch(() => undefined);
}

export default function AccountPasswordPage() {
  const [supabase] = useState(() => createClient());
  const router = useRouter();
  const { addToast } = useToast();
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadUser = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!isMounted) {
        return;
      }

      setUserEmail(user?.email?.trim() || null);
    };

    void loadUser();

    return () => {
      isMounted = false;
    };
  }, [supabase]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!currentPassword || !nextPassword || !confirmPassword) {
      setError("Enter your current password and confirm the replacement password.");
      return;
    }

    if (nextPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    if (currentPassword === nextPassword) {
      setError("Choose a new password instead of reusing the current one.");
      return;
    }

    setIsSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) {
        throw userError;
      }

      const email = user?.email?.trim();
      if (!email) {
        throw new Error("No authenticated email address was found.");
      }

      const { error: reauthError } = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (reauthError) {
        await reportAuthActivity("auth.login.failed");
        setError("Current password is incorrect.");
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: nextPassword,
      });
      if (updateError) {
        throw updateError;
      }

      await reportAuthActivity("auth.password.changed");

      setCurrentPassword("");
      setNextPassword("");
      setConfirmPassword("");
      setSuccess("Password updated.");
      addToast("Password updated.", "success");
      router.refresh();
    } catch (submissionError) {
      setError(getErrorMessage(submissionError));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <WorkspaceFrame theme="neutral">
      <header className="flex h-[50px] shrink-0 items-center gap-2 border-b border-slate-200 bg-white pl-3.5 pr-2.5 max-lg:pl-3">
        <Link
          href="/"
          aria-label="Back to Trellis"
          title="Back to Trellis"
          className={`${WORKSTATION_GHOST_BUTTON_CLASS} -ml-1.5 w-[30px] px-0`}
        >
          <ArrowLeft aria-hidden="true" />
        </Link>
        <span aria-hidden="true" className={`${CATALOG_ICON_TILE_CLASS} h-[26px] w-[26px] max-sm:hidden [&_svg]:h-[15px] [&_svg]:w-[15px]`}>
          <KeyRound />
        </span>
        <h1 className="truncate text-pane-section font-[650] text-slate-900">Change password</h1>
      </header>

      <div className="app-scrollbar min-h-0 flex-1 overflow-y-auto bg-white">
        <div className={CONFIG_PAGE_CLASS}>
          <ConfigSection title="Account" help="The account you are signed in with.">
            <ReadOnlyField label="Signed in account" value={userEmail || "Loading account email..."} />
          </ConfigSection>

          <ConfigSection
            title="Password"
            help="Confirm your current password, then choose the replacement password you want to use for future sign-ins."
          >
            <form onSubmit={handleSubmit} className="grid min-w-0 gap-4">
              <div className="min-w-0">
                <label htmlFor="current-password" className={CONFIG_LABEL_CLASS}>
                  Current password
                </label>
                <input
                  id="current-password"
                  data-testid="account-password-current"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  className={configControlClass()}
                  required
                />
              </div>

              <div className="min-w-0">
                <label htmlFor="next-password" className={CONFIG_LABEL_CLASS}>
                  New password
                </label>
                <input
                  id="next-password"
                  data-testid="account-password-next"
                  type="password"
                  autoComplete="new-password"
                  value={nextPassword}
                  onChange={(event) => setNextPassword(event.target.value)}
                  className={configControlClass()}
                  required
                />
              </div>

              <div className="min-w-0">
                <label htmlFor="confirm-password" className={CONFIG_LABEL_CLASS}>
                  Confirm new password
                </label>
                <input
                  id="confirm-password"
                  data-testid="account-password-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  className={configControlClass()}
                  required
                />
              </div>

              {error ? (
                <p role="alert" className="rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-3 text-pane-body text-red-800">
                  {error}
                </p>
              ) : null}

              {success ? (
                <p role="status" className="rounded-[10px] border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-pane-body text-emerald-800">
                  {success}
                </p>
              ) : null}

              <div>
                <AppButton
                  data-testid="account-password-submit"
                  type="submit"
                  tone="solid"
                  disabled={isSaving}
                >
                  {isSaving ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : (
                    <>
                      Update Password <ShieldCheck aria-hidden="true" />
                    </>
                  )}
                </AppButton>
              </div>
            </form>
          </ConfigSection>

          <ConfigSection title="Password recovery" help="What this release supports when a password is lost.">
            <div className="grid gap-2 text-pane-body leading-relaxed text-slate-600">
              <p>
                This flow changes the password for the currently signed-in user.
              </p>
              <p>
                Recovery emails and self-service password reset remain out of
                scope for the first hosted release.
              </p>
              <p>
                If you no longer know the current password, contact the release
                owner or delegated auth operator for a manual reset.
              </p>
            </div>
          </ConfigSection>
        </div>
      </div>
    </WorkspaceFrame>
  );
}
