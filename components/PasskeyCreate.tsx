"use client";

import { useRef, useState } from "react";

import { PasskeyBrowserNotice } from "@/components/PasskeyAction";
import { pillButtonClass } from "@/components/ui";
import { passkeyError } from "@/lib/auth/passkey-browser";
import { registerPasskeyWithName } from "@/lib/auth/passkey-register";
import { createClient } from "@/lib/supabase/client";

/**
 * パスキーを作る画面 (SPEC.md §3.2・§3.3 / v1.67。Figma A3-1〜A3-3)
 *
 * 新規登録(招待URL)と再登録リンクで使う。押したら
 *   1. 先にサーバーでログインの状態を作る (prepare。新規登録なら会員を作る)
 *   2. その場で端末にパスキーを作る (顔・指紋の確認)
 * を続けて行い、作っている間は「パスキーを作っています」、できたら
 * 「登録しました」と3つの段(顔・指紋 › パスキー › ログイン)を出す。
 *
 * ブラウザによっては、通信を待ったあとだと端末の確認を出してくれない
 * (押した直後でないと許されない)。そのときは同じ画面に「パスキーを作る」を
 * 出して、もう一度押してもらう。1 はやり直さない。
 */
export type PasskeyPhase = "idle" | "working" | "retry" | "done";

/** knownName: 端末に保存するパスキーの名前 (ユーザーID。v1.68)。分かっていれば渡す */
export function usePasskeyCreation(knownName?: string | null) {
  const [phase, setPhase] = useState<PasskeyPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const prepared = useRef(false);
  const nameRef = useRef<string | null>(knownName ?? null);
  nameRef.current = nameRef.current ?? knownName ?? null;

  async function register() {
    setPhase("working");
    setError(null);
    try {
      const result = await registerPasskeyWithName(createClient(), nameRef.current);
      if (result.error || !result.data) {
        const { name } = (result.error ?? {}) as { name?: string };
        setError(name === "NotAllowedError" ? null : passkeyError(result.error, "パスキーを作れませんでした。"));
        setPhase("retry");
        return;
      }
      setPhase("done");
    } catch (caught) {
      const { name } = (caught ?? {}) as { name?: string };
      setError(name === "NotAllowedError" ? null : passkeyError(caught, "パスキーを作れませんでした。"));
      setPhase("retry");
    }
  }

  /** prepare はエラーの文を返す (成功なら null) */
  async function start(prepare: () => Promise<string | null>) {
    if (phase === "working") return;
    if (!prepared.current) {
      setPhase("working");
      setError(null);
      const message = await prepare();
      if (message) {
        setError(message);
        setPhase("idle");
        return;
      }
      prepared.current = true;
    }
    await register();
  }

  /** 登録で決まったユーザーID (サーバーが返したもの) を名前にする */
  function setName(name: string | null) {
    nameRef.current = name;
  }

  return { phase, error, start, retry: register, setName };
}

/** 作っている間・やり直し・できたときの全画面 */
export function PasskeyCreating({
  phase,
  error,
  onRetry,
}: {
  phase: Exclude<PasskeyPhase, "idle">;
  error: string | null;
  onRetry: () => void;
}) {
  const done = phase === "done";
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[var(--background)]">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center px-6 text-center">
        <FaceFrame tone={done ? "done" : phase === "working" ? "active" : "idle"} />
        <h1 className="mt-7 text-[28px] font-bold leading-tight" aria-live="polite">
          {done ? "登録しました" : "パスキーを作っています"}
        </h1>
        <p className="mt-2 text-[17px] text-[var(--muted)]">
          {done ? (
            <>
              次からはパスキーで
              <br />
              ログインできます。
            </>
          ) : (
            "顔か指紋で確かめてください。"
          )}
        </p>
        {done ? <Steps /> : null}
        {phase === "retry" ? (
          <div className="mt-6 w-full space-y-2">
            <PasskeyBrowserNotice />
            {error ? (
              <p role="alert" className="text-[15px] text-[var(--danger-fg)]">
                {error}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {done || phase === "retry" ? (
        <div className="mx-auto w-full max-w-sm px-5 pb-[calc(env(safe-area-inset-bottom)+20px)]">
          {done ? (
            <button type="button" onClick={() => window.location.replace("/")} className={pillButtonClass}>
              はじめる
            </button>
          ) : (
            <button type="button" onClick={onRetry} className={pillButtonClass}>
              パスキーを作る
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Steps() {
  const items: { label: string; icon: React.ReactNode; tone?: "done" }[] = [
    {
      label: "顔・指紋",
      icon: (
        <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9.5 9.5v1M14.5 9.5v1M12 9.5v3h-1M9.5 15.5c1.4 1.1 3.6 1.1 5 0" />
      ),
    },
    { label: "パスキー", icon: <KeyPath /> },
    { label: "ログイン", icon: <path d="m6 12.5 4 4 8-9" />, tone: "done" },
  ];
  return (
    <ol className="mt-8 flex items-start gap-2 rounded-[20px] bg-[var(--cell)] px-4 py-3.5">
      {items.map((item, index) => (
        <li key={item.label} className="flex items-start gap-2">
          {index > 0 ? (
            <span aria-hidden className="mt-3 text-[var(--muted)]">
              ›
            </span>
          ) : null}
          <span className="flex w-[64px] flex-col items-center gap-1.5">
            <span
              className={`grid h-10 w-10 place-items-center rounded-[11px] ${
                item.tone === "done" ? "bg-[var(--success-bg)] text-[var(--success-fg)]" : "bg-[var(--fill)]"
              }`}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                {item.icon}
              </svg>
            </span>
            <span className="text-[13px]">{item.label}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function KeyPath() {
  return (
    <>
      <circle cx="8" cy="12" r="3.5" />
      <path d="M11.5 12H20M17 12v3M19.5 12v2" />
    </>
  );
}

/**
 * 顔認証の枠の絵 (Figma A3)。作る前は黒、作っている間は青、できたら緑で
 * 中がチェックに変わる。右下に鍵の丸い印
 */
export function FaceFrame({ tone }: { tone: "idle" | "active" | "done" }) {
  const color = tone === "done" ? "var(--success-fg)" : tone === "active" ? "var(--tint-solid)" : "var(--foreground)";
  return (
    <span className="relative inline-block" style={{ width: 112, height: 112, color }} aria-hidden>
      <svg viewBox="0 0 112 112" width="112" height="112" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 34V20A12 12 0 0 1 20 8h14M78 8h14a12 12 0 0 1 12 12v14M104 78v14a12 12 0 0 1-12 12H78M34 104H20A12 12 0 0 1 8 92V78" />
        {tone === "done" ? (
          <path d="m34 57 15 15 29-31" strokeWidth="7" />
        ) : (
          <>
            <path d="M38 40v8M74 40v8M56 40v20h-5" />
            <path d="M40 72c9 8 23 8 32 0" />
          </>
        )}
      </svg>
      {tone !== "idle" ? (
        <span
          className="absolute -bottom-2 -right-2 grid h-11 w-11 place-items-center rounded-full border-[3px] border-[var(--background)] text-white"
          style={{ backgroundColor: color }}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <KeyPath />
          </svg>
        </span>
      ) : null}
    </span>
  );
}
