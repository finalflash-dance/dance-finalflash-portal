"use client";

import { useCallback, useEffect, useState } from "react";

import {
  KEY_HISTORY_LIMIT,
  toKeyHolderRows,
  type KeyHolderRow,
} from "@/lib/club-key";
import { KeyAvatar, KeysHistory } from "@/components/KeysHistory";
import { BoardMessages } from "@/components/BoardMessages";
import type { BoardMessage } from "@/lib/board-messages";
import { confirmAction } from "@/lib/confirm";
import { dbErrorMessage } from "@/lib/error-message";
import { keyDuration } from "@/lib/key-time";
import { UNDO_WINDOW_MS } from "@/lib/key-undo";
import { useCanWrite } from "@/lib/role";
import { createClient } from "@/lib/supabase/client";
import { useLiveRefresh } from "@/lib/use-live-refresh";
import { formatAsTokyoDateTime } from "@/lib/time";
import { showToast } from "@/lib/toast";

/**
 * 「部室の鍵の所持」ボード (SPEC.md §6.1.2)
 *
 * 部室の鍵は1本しかなく手渡しで回っているので、今どこにあるかを共有する。
 * **受け取った人がボタンを押すだけ**で所持者が変わる。渡す側の操作も要ると、
 * 片方が忘れた時点で表示が止まってしまうため。
 *
 * 記録は1行を書き換えるのではなく**受け渡しのたびに1行足す**。
 * 履歴が残って行方をたどれるうえ、同時操作の競合を考えなくてよい。
 * 施錠状況ボード (§6.1.1) と違い**日付でリセットしない** —
 * 鍵は日をまたいで同じ人が持っているのが普通なので。
 */

/** 施錠状況ボードと同じ間隔で見直す。**15秒** (SPEC §6.1.1 / v1.14) */
const POLL_INTERVAL_MS = 15_000;

export function ClubKeyBoard({
  initialRows,
  currentUserId,
  initialMessages,
}: {
  /** 新しい順。先頭が現在の所持者 */
  initialRows: KeyHolderRow[];
  currentUserId: string;
  /** 部室の鍵についての連絡 (§6.1.3 / v1.27)。日付では区切らない */
  initialMessages: BoardMessage[];
}) {
  const [rows, setRows] = useState(initialRows);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [now, setNow] = useState<number>();

  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canWrite = useCanWrite();

  const refresh = useCallback(async () => {
    const supabase = createClient();
    const { data, error: fetchError } = await supabase
      .from("club_key_holders")
      .select("id, user_id, taken_at, profiles(username)")
      .order("taken_at", { ascending: false })
      .limit(KEY_HISTORY_LIMIT);

    if (fetchError) {
      setError(dbErrorMessage("最新の状態を取得できませんでした", fetchError));
      return;
    }
    setError(null);
    setRows(toKeyHolderRows(data));
  }, []);

  useLiveRefresh(refresh, POLL_INTERVAL_MS);

  const holder = rows[0] ?? null;
  const previous = rows[1] ?? null;
  const isMine = holder?.userId === currentUserId;

  async function claim() {
    if (
      !await confirmAction(
        "あなたが部室の鍵を持っていることにします。\n全員の画面に所持者として表示されます。",
      )
    ) {
      return;
    }

    setPending(true);
    setError(null);

    // 登録は **API 経由** (v1.15)。ここから直接 insert していると、
    // 実際には受け取っていない人が「◯◯が鍵を持っています」の通知だけを
    // 全員へ流せてしまう。RLS の「自分の分しか宣言できない」条件は
    // サーバー側でもセッションのクライアントを使うことで効いたままにしてある
    const res = await fetch("/api/club-key/claim", { method: "POST" });

    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      setPending(false);
      setError(data?.error ?? "登録できませんでした。");
      return;
    }

    await refresh();
    setHistoryRevision((revision) => revision + 1);
    setPending(false);
    // 押し間違いは8秒以内なら戻せる (v1.50.4)。通知はサーバーがそのあいだ待つ
    showToast("受け取ったと報告しました", {
      durationMs: UNDO_WINDOW_MS,
      action: { label: "取り消す", run: () => void undoClaim() },
    });
  }

  async function undoClaim() {
    setPending(true);
    setError(null);
    const res = await fetch("/api/club-key/claim", { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "取り消せませんでした。");
    }
    await refresh();
    setHistoryRevision((revision) => revision + 1);
    setPending(false);
  }

  return (
    <>
      <section className="space-y-3 rounded-2xl bg-[var(--cell)] p-3">
        {error ? <p role="alert" className="text-[13px] text-[var(--danger-fg)]">{error}</p> : null}
        {holder ? (
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.2fr)] items-stretch gap-2">
            <div className="rounded-xl bg-[var(--background)] p-3">
              <p className="mb-2 text-[12px] text-[var(--muted)]">前の所持者</p>
              {previous ? <KeyAvatar username={previous.username} /> : null}
              <p className="mt-1 break-words text-[15px] font-semibold">{previous?.username ?? "記録なし"}</p>
            </div>
            <div aria-hidden className="flex flex-col items-center justify-center gap-0.5 text-[var(--tint)]">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="8" cy="15" r="4" />
                <path d="m11 12 8-8m-3 3 3 3m-1-5 3 3" />
              </svg>
              <span>→</span>
            </div>
            <div className="rounded-xl border border-[var(--tint)] bg-[var(--background)] p-3">
              <p className="mb-2 text-[12px] font-semibold text-[var(--tint)]">現在の所持者</p>
              <KeyAvatar username={holder.username} />
              <p className="mt-1 break-words text-[16px] font-bold">
                {holder.username}{isMine ? <span className="text-[12px] font-normal text-[var(--muted)]">(自分)</span> : null}
              </p>
              <time dateTime={holder.takenAt} className="block text-[12px] text-[var(--muted)]">
                {formatAsTokyoDateTime(holder.takenAt)}から
              </time>
              {now !== undefined ? (
                <span className="mt-1 inline-block rounded-full bg-[var(--fill)] px-2 py-0.5 text-[12px] text-[var(--muted)]">
                  {keyDuration(holder.takenAt, now)}経過
                </span>
              ) : null}
            </div>
          </div>
        ) : <p className="text-[15px] text-[var(--muted)]">まだ登録されていません</p>}

        {canWrite ? (
          <button
            type="button"
            onClick={claim}
            disabled={pending || isMine}
            className="h-11 w-full rounded-full bg-[var(--tint-solid)] px-4 text-[15px] font-semibold text-white active:opacity-70 disabled:bg-[var(--fill)] disabled:text-[var(--muted)]"
          >
            {isMine ? "自分が持っている" : "自分が受け取った"}
          </button>
        ) : null}

        <BoardMessages
          scope="club_key"
          date={null}
          initialMessages={initialMessages}
          currentUserId={currentUserId}
        />
      </section>
      <KeysHistory kind="club-key" revision={historyRevision} />
    </>
  );
}
