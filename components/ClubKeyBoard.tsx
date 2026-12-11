"use client";

import { useCallback, useState } from "react";

import {
  KEY_HISTORY_LIMIT,
  toKeyHolderRows,
  type KeyHolderRow,
} from "@/lib/club-key";
import { KeysHistory } from "@/components/KeysHistory";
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
    <section className="rounded-2xl bg-[var(--cell)] p-3">
      {/* 見出しは画面の「部室の鍵」(v1.50.4 で画面を分けた) */}
      <h2 className="sr-only">部室の鍵</h2>

      {error ? (
        <p role="alert" className="mt-1 text-[13px] text-[var(--danger-fg)]">
          {error}
        </p>
      ) : null}

      {/* 持っている人を大きく (v1.31.11)。いつからかは下に小さく */}
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          {holder ? (
            <>
              <p className="text-[13px] text-[var(--muted)]">いま持っている人</p>
              <p className="truncate text-[18px] font-bold">
                {holder.username}
                {isMine ? (
                  <span className="ml-1 text-[14px] font-normal text-[var(--muted)]">(自分)</span>
                ) : null}
              </p>
              <p className="text-[13px] text-[var(--muted)]">
                {formatAsTokyoDateTime(holder.takenAt)} から
              </p>
            </>
          ) : (
            <p className="text-[15px] text-[var(--muted)]">まだ登録されていません</p>
          )}
        </div>

        {/*
         * ボタンは**すりガラス**にしてある (v1.14.2)。タブバーと同じ質感で、
         * 「押せるもの」であることが枠線よりはっきり出る。角は大きめに丸めて
         * タブバーのピルと揃える。
         *
         * 文言は「自分が受け取った」(v1.31.11。旧「所持中に変更」)。
         * **今の状態ではなく、押すと何が起きるかを書く。**
         * 「私が持っています」は事実の申告に読め、既に自分が持っている人が
         * 押してよいのか迷う。
         */}
        {/* 閲覧のみ (v1.30) は鍵を受け取らないので、ボタンごと出さない */}
        {canWrite ? (
          <button
            type="button"
            onClick={claim}
            disabled={pending || isMine}
            className="h-11 shrink-0 rounded-full bg-[var(--tint-solid)] px-4 text-[15px] font-semibold text-white active:opacity-70 disabled:bg-[var(--fill)] disabled:text-[var(--muted)]"
          >
            {isMine ? "自分が持っている" : "自分が受け取った"}
          </button>
        ) : null}
      </div>

    </section>
    {/* 受け渡しの履歴は下の「これまでの記録」へ (v1.50.4) */}
    <KeysHistory kind="club-key" revision={historyRevision} />
    </>
  );
}

