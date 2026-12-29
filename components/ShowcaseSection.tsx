"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { MemberPicker, type PickerPerson } from "@/components/MemberPicker";
import { Sheet } from "@/components/Sheet";
import {
  ErrorMessage,
  Field,
  buttonClass,
  destructiveButtonClass,
  groupClass,
  inputClass,
  smallButtonClass,
} from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import { OFF_ROSTER_ROLES } from "@/lib/constants";
import { dbErrorMessage } from "@/lib/error-message";
import { splitMemberName } from "@/lib/member-name";
import { isMissingRelation } from "@/lib/schema-errors";
import {
  isGenreLead,
  type Showcase,
  type ShowcasePerson,
  type ShowcaseViewer,
} from "@/lib/showcases";
import { createClient } from "@/lib/supabase/client";
import { formatDateLabel, normalizeDateInput, todayInTokyo } from "@/lib/time";
import { showToast } from "@/lib/toast";

const names = (people: readonly ShowcasePerson[]) =>
  people.map((person) => splitMemberName(person.username).name).join("・");

/**
 * ジャンルショーケースの枠の一覧 (SPEC.md §3.10 / v1.97)
 *
 * 見るのは現役の誰でも。作る・直す・コレオを決めるのは部門長と3役だけ (RLS も同じ条件)。
 */
export function ShowcaseSection({
  genreCode,
  genreId,
  showcases,
  leads,
  viewer,
}: {
  genreCode: string;
  genreId: number;
  /** このジャンルの、本番がまだの枠 */
  showcases: Showcase[];
  /** このジャンルの部門長 */
  leads: ShowcasePerson[];
  viewer: ShowcaseViewer;
}) {
  /** 開いている窓。"new" は新しく作る */
  const [editing, setEditing] = useState<Showcase | "new" | null>(null);
  const canManage = isGenreLead(viewer, genreId);

  if (showcases.length === 0 && !canManage && leads.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-[14px] text-[var(--muted)]">
          ショーケース
          {leads.length > 0 ? <span className="ml-2">部門長: {names(leads)}</span> : null}
        </h3>
        {canManage ? (
          <button
            type="button"
            onClick={() => setEditing("new")}
            aria-label={`${genreCode}のショーケースを作る`}
            className={smallButtonClass}
          >
            作る
          </button>
        ) : null}
      </div>

      {showcases.length > 0 ? (
        <ul className={groupClass}>
          {showcases.map((showcase) => {
            const body = (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] font-semibold leading-[22px]">
                  {showcase.name}
                </span>
                <span className="block text-[14px] leading-[20px] text-[var(--muted)]">
                  本番 {formatDateLabel(showcase.performanceDate)}・コレオ{" "}
                  {showcase.choreographers.length > 0 ? names(showcase.choreographers) : "未定"}
                </span>
              </span>
            );
            return (
              <li key={showcase.id}>
                {canManage ? (
                  <button
                    type="button"
                    onClick={() => setEditing(showcase)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left active:bg-[var(--fill)]"
                  >
                    {body}
                    <span aria-hidden className="text-[18px] text-[var(--muted)]">›</span>
                  </button>
                ) : (
                  <div className="flex items-center px-3 py-2">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}

      {editing ? (
        <ShowcaseSheet
          genreCode={genreCode}
          genreId={genreId}
          showcase={editing === "new" ? null : editing}
          currentUserId={viewer.userId}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

/** 枠を作る・直す窓 */
function ShowcaseSheet({
  genreCode,
  genreId,
  showcase,
  currentUserId,
  onClose,
}: {
  genreCode: string;
  genreId: number;
  showcase: Showcase | null;
  currentUserId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(showcase?.name ?? "");
  const [date, setDate] = useState<string>(showcase?.performanceDate ?? "");
  const [picked, setPicked] = useState<ShowcasePerson[]>(showcase?.choreographers ?? []);
  const [people, setPeople] = useState<PickerPerson[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 作った直後にコレオの保存だけ失敗したとき、押し直しで枠を2つ作らないように覚えておく */
  const [savedId, setSavedId] = useState<string | null>(showcase?.id ?? null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error: loadError } = await createClient()
        .from("profiles")
        .select("user_id, username, main_genre_id")
        .not("role", "in", OFF_ROSTER_ROLES)
        .order("generation", { ascending: false })
        .order("username");
      if (cancelled) return;
      if (loadError) setError(dbErrorMessage("名簿を取得できませんでした", loadError));
      setPeople(
        ((data ?? []) as { user_id: string; username: string; main_genre_id: number }[]).map(
          (row) => ({ userId: row.user_id, username: row.username, mainGenreId: row.main_genre_id }),
        ),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const valid =
    name.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= todayInTokyo();

  async function save() {
    setPending(true);
    setError(null);
    const supabase = createClient();
    const fields = { name: name.trim(), performance_date: date };

    let id = savedId;
    if (id) {
      // 消されていたり権限が外れていたりすると0件で返る。0件のまま「保存しました」にしない
      const { data, error: updateError } = await supabase
        .from("showcases")
        .update(fields)
        .eq("id", id)
        .select("id");
      if (updateError || !data?.length) {
        fail("保存できませんでした", updateError);
        return;
      }
    } else {
      const { data, error: insertError } = await supabase
        .from("showcases")
        .insert({ ...fields, genre_id: genreId, created_by: currentUserId })
        .select("id")
        .single();
      if (insertError || !data) {
        fail("作れませんでした", insertError);
        return;
      }
      id = (data as { id: string }).id;
      setSavedId(id);
    }

    // 変えた人だけを書く。窓を開いているあいだに、ほかの人が足したコレオを消さないため
    const before = new Set((showcase?.choreographers ?? []).map((person) => person.userId));
    const after = new Set(picked.map((person) => person.userId));
    const added = [...after].filter((userId) => !before.has(userId));
    const removed = [...before].filter((userId) => !after.has(userId));
    if (added.length > 0) {
      const { error: addError } = await supabase
        .from("showcase_choreographers")
        .upsert(
          added.map((userId) => ({ showcase_id: id, user_id: userId })),
          { onConflict: "showcase_id,user_id", ignoreDuplicates: true },
        );
      if (addError) {
        fail("コレオを保存できませんでした", addError);
        return;
      }
    }
    if (removed.length > 0) {
      const { error: removeError } = await supabase
        .from("showcase_choreographers")
        .delete()
        .eq("showcase_id", id)
        .in("user_id", removed);
      if (removeError) {
        fail("コレオを外せませんでした", removeError);
        return;
      }
    }

    setPending(false);
    showToast(showcase ? "ショーケースを変更しました" : "ショーケースを作りました");
    onClose();
    router.refresh();
  }

  function fail(action: string, cause: { code?: string; message: string } | null) {
    setPending(false);
    setError(
      isMissingRelation(cause)
        ? `${action}。データベース更新(0045)の適用が必要です。`
        : dbErrorMessage(action, cause ?? { code: "PGRST116", message: "" }),
    );
    // 途中まで保存できていることがあるので、後ろの一覧は読み直しておく
    router.refresh();
  }

  async function remove() {
    if (!savedId) return;
    if (
      !(await confirmAction({
        message: `「${name.trim() || showcase?.name}」を削除しますか?\n練習は消えず、${genreCode}のふつうの練習として残ります。`,
        confirmLabel: "削除する",
        destructive: true,
      }))
    ) {
      return;
    }
    setPending(true);
    setError(null);
    const { data, error: deleteError } = await createClient()
      .from("showcases")
      .delete()
      .eq("id", savedId)
      .select("id");
    if (deleteError || !data?.length) {
      fail("削除できませんでした", deleteError);
      return;
    }
    setPending(false);
    showToast("ショーケースを削除しました");
    onClose();
    router.refresh();
  }

  return (
    <Sheet
      title={showcase ? "ショーケースを編集" : `${genreCode}のショーケースを作る`}
      onClose={onClose}
      footer={
        <button type="button" disabled={pending || !valid} onClick={save} className={buttonClass}>
          {pending ? "保存中…" : showcase ? "保存する" : "作る"}
        </button>
      }
    >
      <div className="space-y-4">
        <Field label="名前">
          <input
            value={name}
            maxLength={40}
            placeholder={`例: 追いコン ${genreCode}`}
            disabled={pending}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="本番の日">
          <input
            value={date}
            placeholder="20270310"
            inputMode="numeric"
            disabled={pending}
            onChange={(e) => setDate(normalizeDateInput(e.target.value))}
            onBlur={(e) => setDate(normalizeDateInput(e.target.value))}
            className={inputClass}
          />
        </Field>
        <div role="group" aria-label="コレオ">
          <p className="pb-1 text-[13px] font-medium text-[var(--muted)]">コレオ</p>
          <MemberPicker
            people={people}
            picked={picked}
            genreId={genreId}
            disabled={pending}
            onChange={setPicked}
          />
          <p className="mt-1.5 text-xs text-[var(--muted)]">
            コレオは、このショーケースの練習を本番の日まで足す・直す・消せます。
          </p>
        </div>
        <ErrorMessage>{error}</ErrorMessage>
        {savedId ? (
          <button
            type="button"
            disabled={pending}
            onClick={remove}
            className={destructiveButtonClass}
          >
            このショーケースを削除する
          </button>
        ) : null}
      </div>
    </Sheet>
  );
}
