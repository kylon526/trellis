"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/src/infrastructure/supabase/client";
import { Lock, Loader2, ArrowRight } from "lucide-react";
import { AppButton } from "@/src/components/ui/AppButton";
import {
  DIALOG_DESCRIPTION_CLASS,
  DIALOG_ERROR_CLASS,
  DIALOG_INPUT_CLASS,
  DIALOG_TITLE_CLASS,
} from "@/src/components/ui/dialogStyles";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const supabase = createClient();

  const reportAuthActivity = async (action: string) => {
    await fetch("/api/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => undefined);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      await reportAuthActivity("auth.login.failed");
      setError("Incorrect password.");
      setIsLoading(false);
    } else {
      await reportAuthActivity("auth.login.succeeded");
      router.replace("/");
      router.refresh();
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-4 sm:p-6">
      <div className="w-full max-w-sm rounded-[12px] border border-slate-200 bg-white shadow-[0_24px_56px_-24px_rgba(15,23,42,.28),0_2px_6px_rgba(15,23,42,.06)]">
        <div className="flex flex-col items-center px-6 pb-2 pt-6 text-center max-sm:px-4">
          <span aria-hidden="true" className="mb-3 grid h-10 w-10 place-items-center rounded-[10px] border border-slate-200 bg-slate-50 text-slate-700 [&_svg]:h-[18px] [&_svg]:w-[18px]">
            <Lock />
          </span>
          <h1 className={`${DIALOG_TITLE_CLASS} text-pane-title`}>
            Sign In to Trellis
          </h1>
          <p className={DIALOG_DESCRIPTION_CLASS}>
            This authoring environment is protected.
          </p>
        </div>

        <form onSubmit={handleLogin} className="grid gap-3 px-6 pb-6 pt-4 max-sm:px-4">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address..."
            aria-label="Email address"
            autoComplete="username"
            className={`${DIALOG_INPUT_CLASS} h-[38px]`}
            required
          />

          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Access password..."
            aria-label="Password"
            autoComplete="current-password"
            className={`${DIALOG_INPUT_CLASS} h-[38px]`}
            required
          />

          {error && (
            <p role="alert" className={DIALOG_ERROR_CLASS}>
              {error}
            </p>
          )}

          <AppButton
            type="submit"
            tone="solid"
            disabled={isLoading || !email.trim() || !password}
            className="h-[38px] w-full"
          >
            {isLoading ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <>
                Access Trellis <ArrowRight aria-hidden="true" />
              </>
            )}
          </AppButton>
        </form>
      </div>
    </div>
  );
}
