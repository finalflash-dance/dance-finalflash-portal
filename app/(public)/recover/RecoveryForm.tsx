"use client";

import { useState } from "react";

import { PasskeyAction, PasskeyBrowserNotice } from "@/components/PasskeyAction";
import { ErrorMessage, buttonClass } from "@/components/ui";
import { usePasskeyBrowser } from "@/lib/auth/passkey-browser";

export function RecoveryForm({ token, username }: { token: string; username: string }) {
  const [step, setStep] = useState<"confirm" | "register">("confirm");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const browser = usePasskeyBrowser();

  async function recover() {
    if (pending || browser !== "supported") return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.error ?? "パスキーを再登録できませんでした。");
        return;
      }
      window.history.replaceState(window.history.state, "", "/recover");
      setStep("register");
    } catch {
      setError("通信に失敗しました。電波状況を確認してください。");
    } finally {
      setPending(false);
    }
  }

  if (step === "register") return <PasskeyAction mode="register" />;
  return (
    <div className="space-y-4">
      <p className="break-words text-[15px]"><strong>{username}</strong>としてログインし、パスキーを再登録します。</p>
      <PasskeyBrowserNotice />
      <button type="button" onClick={recover} disabled={pending || browser !== "supported"} className={buttonClass}>
        {pending ? "確認中…" : "ログインしてパスキーを登録する"}
      </button>
      <ErrorMessage>{error}</ErrorMessage>
    </div>
  );
}
