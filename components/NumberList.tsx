"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Sheet } from "@/components/Sheet";
import { ErrorMessage, GroupHeader, Segmented, buttonClass, inputClass } from "@/components/ui";
import { dbErrorMessage } from "@/lib/error-message";
import { numberColor, performanceCountdown } from "@/lib/numbers";
import { useCanWrite } from "@/lib/role";
import { createClient } from "@/lib/supabase/client";
import { formatDateLabel, todayInTokyo } from "@/lib/time";
import type { DateString } from "@/lib/types";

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
  creating,
  onCreatingChange,
}: {
  numbers: NumberSummary[];
  currentUserId: string;
  loadError: string | null;
  isAdmin?: boolean;
  /** 右上の + (画面の見出しの横。NumberCalendarClient) で開く作成の窓 */
  creating: boolean;
  onCreatingChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(loadError);
  const [scope, setScope] = useState<"joined" | "all">("joined");
  const [query, setQuery] = useState("");
  const setCreating = onCreatingChange;
  const [showPast, setShowPast] = useState(false);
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
    setCreating(false);
    router.refresh();
  }

  // Figma C1 (v1.66): 本番が近い順 / 本番が決まっていない / 終わったナンバー
  const upcoming = visible
    .filter((n) => n.performanceDate && n.performanceDate >= today)
    .sort((a, b) => (a.performanceDate ?? "").localeCompare(b.performanceDate ?? ""));
  const undecided = visible.filter((n) => !n.performanceDate);
  const past = visible
    .filter((n) => n.performanceDate && n.performanceDate < today)
    .sort((a, b) => (b.performanceDate ?? "").localeCompare(a.performanceDate ?? ""));

  return (
    <>
      <ErrorMessage>{error}</ErrorMessage>

      <section className="space-y-4" data-tour="numbers" aria-label="ナンバー">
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
          <p className="rounded-2xl bg-[var(--cell)] px-4 py-5 text-center text-[15px] text-[var(--muted)]">
            {isAdmin && scope === "all"
              ? q
                ? "一致するナンバーはありません"
                : "登録されているナンバーはありません"
              : "所属しているナンバーはありません"}
          </p>
        ) : null}

        {upcoming.length > 0 ? (
          <div>
            <GroupHeader>本番が近い順</GroupHeader>
            <NumberRows numbers={upcoming} today={today} isAdmin={isAdmin} />
          </div>
        ) : null}

        {undecided.length > 0 ? (
          <div>
            <GroupHeader>本番が決まっていない</GroupHeader>
            <NumberRows numbers={undecided} today={today} isAdmin={isAdmin} />
          </div>
        ) : null}

        {past.length > 0 ? (
          <div className="space-y-2">
            <button
              type="button"
              aria-expanded={showPast}
              onClick={() => setShowPast((v) => !v)}
              className="flex min-h-12 w-full items-center gap-3 rounded-2xl bg-[var(--cell)] px-4 text-left text-[16px] active:opacity-70"
            >
              <span className="flex-1">終わったナンバー</span>
              <span className="text-[15px] text-[var(--muted)] tabular-nums">{past.length}</span>
              <span aria-hidden className={`text-[var(--muted)] transition-transform duration-300 ${showPast ? "rotate-90" : ""}`}>
                ›
              </span>
            </button>
            {showPast ? <NumberRows numbers={past} today={today} isAdmin={isAdmin} /> : null}
          </div>
        ) : null}
      </section>

      {/* 閲覧のみ (v1.30) はナンバーを作らない。右上の + から窓で作る (v1.66) */}
      {canWrite && creating ? (
        <Sheet title="ナンバーを作る" onClose={() => setCreating(false)}>
          <form onSubmit={create} className="space-y-3">
            <input
              aria-label="ナンバー名"
              value={name}
              placeholder="例: 初心者BREAK"
              disabled={pending}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
            <button type="submit" disabled={pending || name.trim().length === 0} className={buttonClass}>
              作る
            </button>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}

/**
 * ナンバーの行 (Figma C1 / v1.66)。左に本番の月と日 (未定なら「未定」)、
 * ナンバーの色の丸・名前・本番までの日数、右に人数
 */
function NumberRows({
  numbers,
  today,
  isAdmin,
}: {
  numbers: NumberSummary[];
  today: DateString;
  isAdmin: boolean;
}) {
  return (
    <ul className="overflow-hidden rounded-2xl bg-[var(--cell)]">
      {numbers.map((number, index) => {
        const color = numberColor(number.id);
        const outside = isAdmin && !(number.isMember ?? true);
        const date = number.performanceDate ?? null;
        const [, month, day] = date ? date.split("-").map(Number) : [];
        const sub = date
          ? performanceCountdown(date, today)
          : number.nextEvent
            ? `次の練習 ${formatDateLabel(number.nextEvent.date)}`
            : number.isOwner
              ? "本番の日を決める"
              : number.ownerName
                ? `主催: ${number.ownerName}`
                : "本番は未定";
        return (
          <li key={number.id}>
            <Link
              href={`/numbers/${number.id}`}
              className="flex min-h-[64px] items-center gap-3 pl-4 active:bg-[var(--fill)]"
            >
              <span className="w-9 shrink-0 text-center leading-tight tabular-nums">
                {date ? (
                  <>
                    <span className="block text-[11px] text-[var(--muted)]">{month}月</span>
                    <span className="block text-[20px] font-bold">{day}</span>
                  </>
                ) : (
                  <span className="block text-[13px] font-semibold text-[var(--muted)]">未定</span>
                )}
              </span>
              <span
                className={`flex min-h-[64px] min-w-0 flex-1 items-center gap-3 py-2.5 pr-4 ${
                  index > 0 ? "border-t border-[var(--separator)]" : ""
                }`}
              >
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color.bg }} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[16px] font-semibold">{number.name}</span>
                    {outside ? (
                      <span className="shrink-0 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
                        参加外
                      </span>
                    ) : null}
                  </span>
                  <span className="block truncate text-[13px] text-[var(--muted)] tabular-nums">{sub}</span>
                </span>
                <span className="shrink-0 text-[15px] text-[var(--muted)] tabular-nums">{number.memberCount}人</span>
                <span aria-hidden className="text-[18px] text-[var(--muted)]">
                  ›
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
