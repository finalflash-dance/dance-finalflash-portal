"use client";

import Link from "next/link";
import { useState } from "react";

import { ErrorMessage, pillButtonClass, pillSecondaryButtonClass } from "@/components/ui";

export function JoinNumber({
  token,
  name,
  ownerName,
  memberCount,
}: {
  token: string;
  name: string;
  ownerName: string;
  memberCount: number;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/number-invites/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "参加できませんでした。");
        setPending(false);
        return;
      }
      // 戻るでこの画面に来ないように置き換える。移るまで押せないままにする
      window.location.replace(`/numbers/${body.numberId}`);
    } catch {
      setError("通信に失敗しました。電波状況を確認してください。");
      setPending(false);
    }
  }

  return (
    <div className="fixed inset-0 flex flex-col overflow-y-auto bg-[var(--background)]">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="text-[17px] text-[var(--muted)]">このナンバーに参加しますか?</p>
        <h1 className="mt-2 max-w-full text-[30px] font-bold leading-tight [overflow-wrap:anywhere]">{name}</h1>
        <p className="mt-3 text-[15px] text-[var(--muted)] tabular-nums">
          {ownerName ? `主催 ${ownerName}・` : ""}
          {memberCount}人
        </p>
      </div>
      <div className="mx-auto w-full max-w-sm space-y-3 px-5 pb-[calc(env(safe-area-inset-bottom)+20px)]">
        <ErrorMessage>{error}</ErrorMessage>
        <button type="button" onClick={join} disabled={pending} aria-busy={pending} className={pillButtonClass}>
          {pending ? "参加しています…" : "参加する"}
        </button>
        <Link href="/" className={pillSecondaryButtonClass}>
          やめる
        </Link>
      </div>
    </div>
  );
}
