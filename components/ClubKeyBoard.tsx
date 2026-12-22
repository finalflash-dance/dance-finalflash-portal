"use client";

import { useCallback, useState } from "react";

import {
  KEY_HISTORY_LIMIT,
  toKeyHolderRows,
  type KeyHolderRow,
} from "@/lib/club-key";
import { Initial, KeysHistory } from "@/components/KeysHistory";
import { RoundReportButton } from "@/components/RoundReportButton";
import { GroupHeader } from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import { dbErrorMessage } from "@/lib/error-message";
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
 *
 * v1.64: 出すのは「今だれが持っているか」「受け取った」「これまでの記録」だけ。
 * 前の所持者の矢印・経過時間・連絡の欄は外した (多すぎて読みにくかった)
 * v1.82: ボタンは上の真ん中の大きな丸にした (練習場所の開け閉めと同じ形)
 */

/** 施錠状況ボードと同じ間隔で見直す。**15秒** (SPEC §6.1.1 / v1.14) */
const POLL_INTERVAL_MS = 15_000;

export function ClubKeyBoard({
  initialRows,
  currentUserId,
}: {
  /** 新しい順。先頭が現在の所持者 */
  initialRows: KeyHolderRow[];
  currentUserId: string;
}) {
  const [rows, setRows] = useState(initialRows);
  /** 下の「これまでの記録」を読み直す合図 */
  const [historyRevision, setHistoryRevision] = useState(0);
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
  const isMine = holder?.userId === currentUserId;

  async function claim() {
    if (
      !await confirmAction(
        "あなたが部室の鍵を持っていることにします。\n現役全員に通知が届きます。",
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
      {/*
       * v1.82: 上の真ん中に丸いボタン → いま持っている人 → これまでの記録。
       * 練習場所の開け閉めの窓と同じ形にそろえる。自分が持っているあいだは
       * 緑になり押せない。閲覧のみ (v1.30) は鍵を受け取らないので、ボタンごと出さない
       */}
      {canWrite ? (
        <section className="flex flex-col items-center gap-4 pb-6 pt-4">
          <RoundReportButton
            label={isMine ? "部室の鍵は自分が持っています" : "部室の鍵を受け取ったと報告する"}
            active={isMine}
            disabled={pending || isMine}
            onClick={claim}
          >
            <KeyIcon size={52} />
          </RoundReportButton>
          <p className="text-[17px] font-semibold">
            {isMine ? "自分が持っています" : "受け取った"}
          </p>
        </section>
      ) : null}

      <section>
        <GroupHeader>いま持っている人</GroupHeader>
        {error ? (
          <p role="alert" className="px-4 pb-2 text-[13px] text-[var(--danger-fg)]">
            {error}
          </p>
        ) : null}
        <div className="flex min-h-16 items-center gap-3 rounded-2xl bg-[var(--cell)] px-4 py-3">
          {holder ? (
            <>
              <Initial name={holder.username} strong />
              <p className="min-w-0 flex-1 truncate text-[17px] font-semibold">
                {holder.username}
                {isMine ? (
                  <span className="ml-1 text-[14px] font-normal text-[var(--muted)]">(自分)</span>
                ) : null}
              </p>
              <p className="shrink-0 text-[14px] tabular-nums text-[var(--muted)]">
                {formatAsTokyoDateTime(holder.takenAt)}から
              </p>
            </>
          ) : (
            <p className="text-[15px] text-[var(--muted)]">まだ登録されていません</p>
          )}
        </div>
      </section>

      <KeysHistory kind="club-key" revision={historyRevision} />
    </>
  );
}

/** 鍵の絵 */
function KeyIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="8" cy="15.5" r="4.5" />
      <path d="M11.2 12.3L20 3.5M16.2 7.3l3 3" />
    </svg>
  );
}
