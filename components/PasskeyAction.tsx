"use client";

import { useState } from "react";

import { ErrorMessage, buttonClass } from "@/components/ui";
import { passkeyError, usePasskeyBrowser } from "@/lib/auth/passkey-browser";
import { createClient } from "@/lib/supabase/client";

export function PasskeyBrowserNotice() {
  const browser = usePasskeyBrowser();
  if (browser !== "in-app" && browser !== "unsupported") return null;
  return (
    <p role="status" className="rounded-xl bg-[var(--fill)] px-3 py-2 text-[14px]">
      {browser === "in-app" ? "Safari または Chrome で開いてください。" : "パスキーに対応した端末の Safari または Chrome で開いてください。"}
    </p>
  );
}

export function PasskeyAction({
  mode,
  onSuccess,
  label,
}: {
  mode: "signin" | "register";
  onSuccess?: () => void | Promise<void>;
  label?: string;
}) {
  const browser = usePasskeyBrowser();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fallback = mode === "signin" ? "パスキーでログインできませんでした。" : "パスキーを登録できませんでした。";

  async function run() {
    if (pending || browser !== "supported") return;
    setPending(true);
    setError(null);
    try {
      const auth = createClient().auth;
      if (mode === "signin") {
        const result = await auth.signInWithPasskey();
        if (result.error || !result.data?.session) {
          setError(passkeyError(result.error, fallback));
          return;
        }
      } else {
        const result = await auth.registerPasskey();
        if (result.error || !result.data) {
          setError(passkeyError(result.error, fallback));
          return;
        }
      }
      if (onSuccess) await onSuccess();
      else window.location.replace("/");
    } catch (error) {
      setError(passkeyError(error, fallback));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-2">
      <PasskeyBrowserNotice />
      <button type="button" className={buttonClass} disabled={pending || browser !== "supported"} onClick={run}>
        {pending ? "確認中…" : label ?? (mode === "signin" ? "パスキーでログイン" : "この端末にパスキーを登録")}
      </button>
      <ErrorMessage>{error}</ErrorMessage>
    </div>
  );
}
