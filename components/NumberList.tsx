"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ErrorMessage, Segmented, buttonClass, inputClass } from "@/components/ui";
import { dbErrorMessage } from "@/lib/error-message";
import { numberColor, performanceCountdown } from "@/lib/numbers";
import { useCanWrite } from "@/lib/role";
import { createClient } from "@/lib/supabase/client";
import { formatDateLabel, todayInTokyo } from "@/lib/time";

/**
 * 所属ナンバーの一覧と新規作成 (SPEC.md §6.3 / v1.56)
 *
 * - カードに人数・主催・次回練習日を出し、迷わず開けるようにする
 * - 3役(admin)には「参加中」と「すべて・3役」の切り替えと検索を出す(編集は主催のみ)
 *
 * 作成は RLS 経由で直接 insert する (`ins_numbers` が owner_id = auth.uid() を
 * 許可)。作成者がメンバーに入るのは DB のトリガ (trg_numbers_owner_member) の
 * 仕事なので、ここでは number_members を触らない。
 */
export interface NumberSummary {
  id: string;
  name: string;
  isOwner: boolean;
  /** 自分がメンバーに入っているか (3役の「すべて」表示で区別するため) */
  isMember?: boolean;
  ownerName?: string | null;
  memberCount: number;
  nextEvent?: { date: string; startTime: string } | null;
  /** 本番の日 (v1.65 / 0038)。未定・未適用なら null */
  performanceDate?: string | null;
}

export function NumberList({
  numbers,
  currentUserId,
  loadError,
  isAdmin = false,
}: {
  numbers: NumberSummary[];
  currentUserId: string;
  loadError: string | null;
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(loadError);
  const [scope, setScope] = useState<"joined" | "all">("joined");
  const [query, setQuery] = useState("");
  const canWrite = useCanWrite();
  const today = todayInTokyo();

  const joined = numbers.filter((n) => n.isMember ?? true);
  const q = query.trim().toLowerCase();
  const visible = (isAdmin && scope === "all" ? numbers : joined).filter((n) => {
    if (!(isAdmin && scope === "all") || !q) return true;
    return (
      n.name.toLowerCase().includes(q) ||
      (n.ownerName?.toLowerCase().includes(q) ?? false)
    );
  });

  async function create(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    setPending(true);
    setError(null);

    const supabase = createClient();
    // **.select() を付けてはいけない。**
    // PostgreSQL は INSERT ... RETURNING に SELECT ポリシーも適用する。
    // 作成者をメンバーに入れるのは AFTER INSERT トリガなので RETURNING の時点ではまだ見えず、
    // 42501 で落ちる (非メンバーが作成する場合)。
    const { error: insertError } = await supabase
      .from("numbers")
      .insert({ name: trimmed, owner_id: currentUserId });

    setPending(false);
    if (insertError) {
      setError(dbErrorMessage("作成できませんでした", insertError));
      return;
    }
    setName("");
    router.refresh();
  }

  return (
    <>
      <ErrorMessage>{error}</ErrorMessage>

      <section className="space-y-2.5" data-tour="numbers">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold">現在進行中のナンバー</h2>
          <span className="text-[12px] text-[var(--muted)] tabular-nums">
            {visible.length}件
          </span>
        </div>

        {isAdmin ? (
          <Segmented
            label="表示するナンバー"
            size="large"
            value={scope}
            options={[
              { value: "joined", label: `参加中(${joined.length})` },
              { value: "all", label: `すべて・3役(${numbers.length})` },
            ]}
            onChange={setScope}
          />
        ) : null}

        {isAdmin && scope === "all" ? (
          <input
            aria-label="ナンバー名・主催で検索"
            value={query}
            placeholder="ナンバー名・主催で検索"
            onChange={(e) => setQuery(e.target.value)}
            className={inputClass}
          />
        ) : null}

        {visible.length === 0 ? (
          <p className="rounded-xl bg-[var(--cell)] px-4 py-5 text-center text-[15px] text-[var(--muted)]">
            {isAdmin && scope === "all"
              ? q
                ? "一致するナンバーはありません"
                : "登録されているナンバーはありません"
              : "所属しているナンバーはありません"}
          </p>
        ) : (
          <ul className="space-y-2">
            {visible.map((number) => {
              const color = numberColor(number.id);
              const outside = isAdmin && !(number.isMember ?? true);
              return (
                <li key={number.id}>
                  <Link
                    href={`/numbers/${number.id}`}
                    className="flex items-center gap-3 rounded-2xl bg-[var(--cell)] p-3.5 active:opacity-70"
                  >
                    <span
                      aria-hidden
                      className="h-3.5 w-3.5 shrink-0 rounded-full"
                      style={{ backgroundColor: color.bg }}
                    />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[16px] font-semibold">
                          {number.name}
                        </span>
                        {outside ? (
                          <span className="shrink-0 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
                            参加外
                          </span>
                        ) : null}
                      </span>
                      <span className="block truncate text-[13px] text-[var(--muted)] tabular-nums">
                        メンバー{number.memberCount}人
                        {number.isOwner
                          ? "・主催"
                          : number.ownerName
                            ? `・主催: ${number.ownerName}`
                            : ""}
                      </span>
                    </span>
                    {/* 本番が決まっていれば本番と残り日数、未定なら次回の練習 (v1.65) */}
                    {number.performanceDate ? (
                      <span className="shrink-0 text-right tabular-nums leading-tight">
                        <span className="block text-[11px] text-[var(--muted)]">
                          本番 {formatDateLabel(number.performanceDate)}
                        </span>
                        <span className="block text-[15px] font-semibold text-[var(--tint)]">
                          {performanceCountdown(number.performanceDate, today)}
                        </span>
                      </span>
                    ) : number.nextEvent ? (
                      <span className="shrink-0 rounded-full bg-[var(--fill)] px-2.5 py-1 text-[11px] font-semibold text-[var(--tint)] tabular-nums">
                        次回 {formatDateLabel(number.nextEvent.date)} {number.nextEvent.startTime}
                      </span>
                    ) : null}
                    <span aria-hidden className="text-[var(--muted)]">
                      ›
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 閲覧のみ (v1.30) はナンバーを作らない。所属の一覧だけ見せる */}
      {canWrite ? (
        <form
          onSubmit={create}
          className="space-y-2 rounded-2xl bg-[var(--cell)] p-3.5"
          data-tour="number-create"
        >
          <h2 className="text-[15px] font-bold">ナンバーを作る</h2>
          <input
            aria-label="ナンバー名"
            value={name}
            placeholder="例: 初心者BREAK"
            disabled={pending}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
          <button
            type="submit"
            disabled={pending || name.trim().length === 0}
            className={buttonClass}
          >
            作成する
          </button>
        </form>
      ) : null}
    </>
  );
}
