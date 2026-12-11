"use client";

import { useState } from "react";

import { CheckMark } from "@/components/motion/CheckMark";
import { ErrorMessage, buttonClass } from "@/components/ui";
import { passkeyError, usePasskeyBrowser } from "@/lib/auth/passkey-browser";
import { registerPasskeyWithName } from "@/lib/auth/passkey-register";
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
  userName,
  buttonClassName = buttonClass,
}: {
  mode: "signin" | "register";
  /** 端末に保存するパスキーの名前 (ユーザーID。v1.68)。分かっていれば渡す */
  userName?: string | null;
  onSuccess?: () => void | Promise<void>;
  label?: string;
  /** ログイン(A1)は黒い地の上の白い丸ボタン (v1.67) */
  buttonClassName?: string;
}) {
  const browser = usePasskeyBrowser();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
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
        const result = await registerPasskeyWithName(createClient(), userName);
        if (result.error || !result.data) {
          setError(passkeyError(result.error, fallback));
          return;
        }
      }
      // 通ったことをチェックで見せてから移る (v1.65)
      setDone(true);
      await new Promise((resolve) => window.setTimeout(resolve, 520));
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
      <button
        type="button"
        className={`${buttonClassName} gap-2.5`}
        disabled={pending || browser !== "supported"}
        onClick={run}
        aria-busy={pending}
      >
        {done ? <CheckMark size={22} /> : <PasskeyGlyph active={pending} />}
        {done
          ? mode === "signin"
            ? "ログインしました"
            : "登録しました"
          : pending
            ? "確認中…"
            : label ?? (mode === "signin" ? "パスキーでログイン" : "この端末にパスキーを登録")}
      </button>
      <ErrorMessage>{error}</ErrorMessage>
    </div>
  );
}

/**
 * パスキーの絵 (v1.65 / UI v4)。人の形と鍵。確認している間は外の輪が脈打つ
 * (Face ID・Touch ID を待っていることが分かるように)
 */
export function PasskeyGlyph({ active = false, size = 22 }: { active?: boolean; size?: number }) {
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      {active ? (
        <span aria-hidden className="passkey-pulse absolute -inset-1.5 rounded-full border-2 border-current" />
      ) : null}
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        aria-hidden
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="9" cy="7.5" r="3.6" />
        <path d="M2.5 20c0-3.6 2.9-6.2 6.5-6.2 1.5 0 2.9.4 4 1.2" />
        <circle cx="17.5" cy="13" r="2.4" />
        <path d="M17.5 15.4V21M17.5 18.4h1.9M17.5 20.4h1.3" />
      </svg>
    </span>
  );
}
