"use client";

import { PasskeyBrowserNotice, PasskeyGlyph } from "@/components/PasskeyAction";
import { PasskeyCreating, usePasskeyCreation } from "@/components/PasskeyCreate";
import { ErrorMessage, pillButtonClass } from "@/components/ui";
import { usePasskeyBrowser } from "@/lib/auth/passkey-browser";

/**
 * 再登録リンクを開いた画面 (Figma A5)。押すとリンクを使ってログインし、
 * そのままこの端末にパスキーを作る (作っている間とできたときは A3 の画面)
 */
export function RecoveryForm({
  token,
  username,
  revokeExisting,
  expiresLabel,
}: {
  token: string;
  username: string;
  revokeExisting: boolean;
  expiresLabel: string;
}) {
  const browser = usePasskeyBrowser();
  const { phase, error, start, retry } = usePasskeyCreation(username);

  async function prepare(): Promise<string | null> {
    try {
      const res = await fetch("/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        return body?.error ?? "パスキーを再登録できませんでした。";
      }
      window.history.replaceState(window.history.state, "", "/recover");
      return null;
    } catch {
      return "通信に失敗しました。電波状況を確認してください。";
    }
  }

  if (phase !== "idle") return <PasskeyCreating phase={phase} error={error} onRetry={() => void retry()} />;

  return (
    <div className="fixed inset-0 flex flex-col bg-[var(--background)]">
      <h1 className="sr-only">パスキーの再登録</h1>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center px-6 text-center">
        <span className="grid h-24 w-24 place-items-center rounded-full bg-[var(--fill)]">
          <PasskeyGlyph size={40} />
        </span>
        <p className="mt-6 break-all text-[28px] font-bold leading-tight">{username}</p>
        <p className="mt-3 text-[17px] text-[var(--muted)]">
          この端末でパスキーを作り直します。
          {revokeExisting ? (
            <>
              <br />
              前のパスキーは使えなくなります。
            </>
          ) : null}
        </p>
        <div className="mt-5 w-full space-y-2">
          <PasskeyBrowserNotice />
          <ErrorMessage>{error}</ErrorMessage>
        </div>
      </div>
      <div className="mx-auto w-full max-w-sm space-y-3 px-5 pb-[calc(env(safe-area-inset-bottom)+20px)]">
        <p className="text-center text-[13px] text-[var(--muted)]">このリンクは1回だけ・{expiresLabel}まで使えます</p>
        <button
          type="button"
          onClick={() => void start(prepare)}
          disabled={browser !== "supported"}
          className={`${pillButtonClass} gap-2.5`}
        >
          <PasskeyGlyph />
          パスキーを作り直す
        </button>
      </div>
    </div>
  );
}
