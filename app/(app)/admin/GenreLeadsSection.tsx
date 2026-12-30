"use client";

import { useState } from "react";

import { MemberPicker } from "@/components/MemberPicker";
import { Sheet } from "@/components/Sheet";
import { ErrorMessage, buttonClass, groupClass } from "@/components/ui";
import { GENRES, isActiveMember, type GenreDef } from "@/lib/constants";
import { splitMemberName } from "@/lib/member-name";
import type { GenreLead, ShowcasePerson } from "@/lib/showcases";
import { showToast } from "@/lib/toast";

import type { AdminUser } from "./AdminClient";

/**
 * ジャンルごとの部門長 (SPEC.md §3.10 / v1.97)
 *
 * 名簿の1人ずつの編集でなくジャンルの側に置く。代替わりのとき、今の人を外して
 * 次の人を付けるのを1つの窓でできるようにするため。
 */
export function GenreLeadsSection({
  leads,
  onChange,
  users,
}: {
  leads: GenreLead[];
  onChange: (next: GenreLead[]) => void;
  users: AdminUser[];
}) {
  /** 保存はできたが、続きの処理が残ったときの知らせ */
  const [warning, setWarning] = useState<string | null>(null);
  const [editing, setEditing] = useState<GenreDef | null>(null);

  // OB化などで現役から外れた人は DB のトリガが外す。名前の変更にもここで追いつかせる
  const byId = new Map(users.map((user) => [user.userId, user]));
  const leadsOf = (genreId: number): ShowcasePerson[] =>
    leads
      .filter((lead) => lead.genreId === genreId)
      .flatMap((lead) => {
        const user = byId.get(lead.userId);
        return user && isActiveMember(user.role)
          ? [{ userId: user.userId, username: user.username }]
          : [];
      });

  return (
    <section className="space-y-2">
      <h3 className="px-4 text-[13px] text-[var(--muted)]">部門長</h3>
      <ul className={groupClass}>
        {GENRES.map((genre) => {
          const people = leadsOf(genre.id);
          return (
            <li key={genre.id}>
              <button
                type="button"
                onClick={() => setEditing(genre as GenreDef)}
                className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left active:bg-[var(--fill)]"
              >
                <span className="w-24 shrink-0 text-[16px]">{genre.code}</span>
                <span className="min-w-0 flex-1 truncate text-right text-[15px] text-[var(--muted)]">
                  {people.length > 0
                    ? people.map((p) => splitMemberName(p.username).name).join("・")
                    : "未定"}
                </span>
                <span aria-hidden className="text-[18px] text-[var(--muted)]">›</span>
              </button>
            </li>
          );
        })}
      </ul>
      <ErrorMessage>{warning}</ErrorMessage>

      {editing ? (
        <LeadsSheet
          key={editing.id}
          genre={editing}
          current={leadsOf(editing.id)}
          users={users}
          onClose={() => setEditing(null)}
          onSaved={(next, warning) => {
            onChange([
              ...leads.filter((lead) => lead.genreId !== editing.id),
              ...next.map((person) => ({ ...person, genreId: editing.id })),
            ]);
            setEditing(null);
            setWarning(warning);
            showToast(`${editing.code}の部門長を保存しました`);
          }}
        />
      ) : null}
    </section>
  );
}

function LeadsSheet({
  genre,
  current,
  users,
  onClose,
  onSaved,
}: {
  genre: GenreDef;
  current: ShowcasePerson[];
  users: AdminUser[];
  onClose: () => void;
  onSaved: (next: ShowcasePerson[], warning: string | null) => void;
}) {
  const [picked, setPicked] = useState(current);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const before = new Set(current.map((person) => person.userId));
  const after = new Set(picked.map((person) => person.userId));
  const add = [...after].filter((id) => !before.has(id));
  const remove = [...before].filter((id) => !after.has(id));

  async function save() {
    setPending(true);
    setError(null);
    const res = await fetch("/api/admin/genre-leads", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ genreId: genre.id, add, remove }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as {
      leads?: ShowcasePerson[] | null;
      warning?: string;
      error?: string;
    } | null;
    setPending(false);
    if (!res?.ok) {
      setError(body?.error ?? "保存できませんでした。通信を確かめてもう一度お試しください。");
      return;
    }
    onSaved(body?.leads ?? picked, body?.warning ?? null);
  }

  return (
    <Sheet
      title={`${genre.code}の部門長`}
      onClose={onClose}
      footer={
        <div className="space-y-2">
          <ErrorMessage>{error}</ErrorMessage>
          <button
            type="button"
            disabled={pending || add.length + remove.length === 0}
            onClick={save}
            className={buttonClass}
          >
            {pending ? "保存中…" : "保存する"}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <MemberPicker
          people={users
            .filter((user) => isActiveMember(user.role))
            .map((user) => ({
              userId: user.userId,
              username: user.username,
              mainGenreId: user.mainGenreId,
            }))}
          picked={picked}
          genreId={genre.id}
          disabled={pending}
          onChange={setPicked}
        />
        <p className="text-xs text-[var(--muted)]">
          部門長は、{genre.code}のショーケースの練習を足す・直す・消せます。外しても、足した練習は残ります。
        </p>
      </div>
    </Sheet>
  );
}
