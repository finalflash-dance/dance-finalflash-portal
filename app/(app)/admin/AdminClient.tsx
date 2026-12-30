"use client";

import { useEffect, useRef, useState } from "react";

import { GenreLeadsSection } from "./GenreLeadsSection";
import { ShowcaseEventsSection } from "./ShowcaseEventsSection";
import { PasskeyRecoveryControl } from "./PasskeyRecoveryControl";

import { FilterMenu } from "@/components/FilterMenu";
import { ErrorMessage, Field, Switch, inputClass, secondaryButtonClass } from "@/components/ui";
import { buildUsernameFromGenreId } from "@/lib/auth/username";
import { confirmAction } from "@/lib/confirm";
import {
  GENRES,
  GENRE_BY_ID,
  ORGANIZER_LABEL,
  ROLE_LABELS,
  isActiveMember,
  roleLabel,
} from "@/lib/constants";
import { changedFields } from "@/lib/profile-patch";
import type { ShowcaseEvent } from "@/lib/showcase-events";
import type { GenreLead } from "@/lib/showcases";
import type { Role } from "@/lib/types";

/**
 * 管理者画面の操作部 (SPEC.md §6.5 / §6.5.1 / §3.6)
 *
 * 変更はすべて `/api/admin/**` (service role) 経由で行う。
 * profiles の role には RLS の更新ポリシーが無いため、ブラウザから直接は書けない。
 *
 * **保存しても一覧を引き直さない** (router.refresh を使わない)。
 * 数十人の一覧で開いた行と読んでいた位置が毎回先頭に戻るのは操作として苦しいので、
 * 返ってきた値で手元の行だけ差し替える。
 */

export interface AdminUser {
  userId: string;
  username: string;
  generation: number;
  mainGenreId: number;
  displayName: string;
  role: Role;
  /** オーガナイザーの印 (SPEC §3.9)。0043 の列が無い DB では undefined で、欄を出さない */
  isOrganizer?: boolean;
  passkeyCount?: number;
}

/**
 * 在籍の絞り込み。既定は「現役のみ」(SPEC §3.6: 名簿検索の既定)。
 * 閲覧のみ (v1.30) は現役に混ぜない。数は少ないが、名簿に紛れると
 * 一括OB化や権限の確認で見落とす
 */
type Enrollment = "active" | "ob" | "viewer" | "all";

const ENROLLMENT_LABELS: Record<Enrollment, string> = {
  active: "現役のみ",
  ob: "OBのみ",
  viewer: "閲覧のみ",
  all: "全員",
};

export function AdminClient({
  currentUserId,
  initialUsers,
  initialGenreLeads = null,
  initialShowcaseEvents = null,
  loadError,
}: {
  currentUserId: string;
  initialUsers: AdminUser[];
  /** 部門長 (SPEC §3.10)。null = 0045 の表が無い DB で、欄を出さない */
  initialGenreLeads?: GenreLead[] | null;
  /** 行事とコレオ (SPEC §3.10)。null = 0045 の表が無い DB で、欄を出さない */
  initialShowcaseEvents?: ShowcaseEvent[] | null;
  loadError: string | null;
}) {
  const [users, setUsers] = useState(initialUsers);
  const [error, setError] = useState<string | null>(loadError);
  const [notice, setNotice] = useState<string | null>(null);
  // 運営のまとめの「パスキーの再登録」から来たとき (v1.67)。名簿から人を選ぶ。
  // まず人を探すので、検索欄に入って打てる状態にする (v1.68。外部レビュー)
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (window.location.hash === "#recover") {
      setNotice("再登録リンクを出す人を、名前・期・ジャンルで探して選んでください。");
      searchRef.current?.scrollIntoView({ block: "center" });
      searchRef.current?.focus();
    }
  }, []);

  const [query, setQuery] = useState("");
  const [generation, setGeneration] = useState<number | null>(null);
  const [genreId, setGenreId] = useState<number | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment>("active");
  const [withoutPasskeys, setWithoutPasskeys] = useState(false);
  const [organizersOnly, setOrganizersOnly] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const generations = [...new Set(users.map((u) => u.generation))].sort(
    (a, b) => b - a,
  );

  const filtered = users
    .filter((u) =>
      enrollment === "all"
        ? true
        : enrollment === "ob"
          ? u.role === "ob"
          : enrollment === "viewer"
            ? u.role === "viewer"
            : isActiveMember(u.role),
    )
    .filter((u) => !withoutPasskeys || u.passkeyCount === 0)
    .filter((u) => !organizersOnly || u.isOrganizer)
    .filter((u) => generation === null || u.generation === generation)
    .filter((u) => genreId === null || u.mainGenreId === genreId)
    .filter((u) => matchesQuery(u, query));

  /** 保存後に手元の行だけ差し替える */
  function replaceUser(next: AdminUser) {
    setUsers((prev) =>
      prev.map((u) => (u.userId === next.userId ? next : u)),
    );
  }

  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-4">
      <h1 className="text-[28px] font-bold leading-tight">管理者</h1>

      {/* 人数の要約 (v1.42)。押すとその人たちに絞り込む */}
      <div className="grid grid-cols-4 gap-2" aria-label="人数">
        {(
          [
            { label: "現役", count: users.filter((u) => isActiveMember(u.role)).length, on: () => setEnrollment("active") },
            { label: "OB/OG", count: users.filter((u) => u.role === "ob").length, on: () => setEnrollment("ob") },
            { label: "折衝", count: users.filter((u) => u.role === "coordinator").length, color: "text-[var(--info)]" },
            { label: "3役", count: users.filter((u) => u.role === "admin").length, color: "text-[var(--accent)]" },
          ] as { label: string; count: number; on?: () => void; color?: string }[]
        ).map((tile) => {
          const body = (
            <>
              <span className={`block text-[24px] font-bold leading-none tabular-nums ${tile.color ?? ""}`}>
                {tile.count}
              </span>
              <span className="mt-1 block text-[12px] text-[var(--muted)]">{tile.label}</span>
            </>
          );
          return tile.on ? (
            <button
              key={tile.label}
              type="button"
              onClick={tile.on}
              className="rounded-2xl bg-[var(--cell)] px-3 py-3 text-left active:opacity-70"
            >
              {body}
            </button>
          ) : (
            <div key={tile.label} className="rounded-2xl bg-[var(--cell)] px-3 py-3">
              {body}
            </div>
          );
        })}
      </div>

      <ErrorMessage>{error}</ErrorMessage>
      {notice ? (
        <p className="rounded-lg bg-[var(--surface)] px-3 py-2 text-[15px]">
          {notice}
        </p>
      ) : null}

      <BulkGraduateSection
        users={users}
        currentUserId={currentUserId}
        onError={setError}
        onNotice={setNotice}
        onGraduated={(ids) =>
          setUsers((prev) =>
            prev.map((u) =>
              ids.includes(u.userId)
                ? { ...u, role: "ob", isOrganizer: u.isOrganizer === undefined ? undefined : false }
                : u,
            ),
          )
        }
      />

      {initialGenreLeads ? (
        <GenreLeadsSection
          initialLeads={initialGenreLeads}
          users={users}
          onError={setError}
          onNotice={setNotice}
        />
      ) : null}

      {initialShowcaseEvents ? (
        <ShowcaseEventsSection
          initialEvents={initialShowcaseEvents}
          users={users}
          onError={setError}
          onNotice={setNotice}
        />
      ) : null}

      <section className="space-y-3" data-tour="admin-users">
        <h2 className="text-[17px] font-semibold">
          ユーザー一覧
          <span className="ml-2 text-[13px] font-normal text-[var(--muted)]">
            {filtered.length} / {users.length}人
          </span>
        </h2>

        {/* 条件のチップは1つのプルダウンにまとめる (v1.65) */}
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={query}
            ref={searchRef}
            placeholder="名前・期・ジャンルで探す(例: 22BREAK)"
            aria-label="名前・期・ジャンルで検索"
            onChange={(e) => setQuery(e.target.value)}
            className={`${inputClass} min-w-0 flex-1`}
          />
          <FilterMenu
            summary={[
              ENROLLMENT_LABELS[enrollment].replace("のみ", ""),
              generation !== null ? `${generation}期` : null,
              genreId !== null ? GENRES.find((g) => g.id === genreId)?.code : null,
              withoutPasskeys ? "パスキー未登録" : null,
              organizersOnly ? ORGANIZER_LABEL : null,
            ].filter(Boolean).join("・")}
            sections={[
              {
                label: "在籍",
                options: (["active", "ob", "viewer", "all"] as const).map((value) => ({
                  key: value,
                  label: ENROLLMENT_LABELS[value],
                  on: enrollment === value,
                  onSelect: () => setEnrollment(value),
                })),
              },
              ...(users.some((user) => user.isOrganizer !== undefined)
                ? [{
                    label: "権限",
                    options: [
                      { key: "all", label: "すべて", on: !organizersOnly, onSelect: () => setOrganizersOnly(false) },
                      { key: "organizer", label: ORGANIZER_LABEL, on: organizersOnly, onSelect: () => setOrganizersOnly(true) },
                    ],
                  }]
                : []),
              ...(users.some((user) => user.passkeyCount !== undefined)
                ? [{
                    label: "パスキー",
                    options: [
                      { key: "all", label: "すべて", on: !withoutPasskeys, onSelect: () => setWithoutPasskeys(false) },
                      { key: "none", label: "パスキー未登録", on: withoutPasskeys, onSelect: () => setWithoutPasskeys(true) },
                    ],
                  }]
                : []),
              {
                label: "期",
                options: [
                  { key: "all", label: "すべて", on: generation === null, onSelect: () => setGeneration(null) },
                  ...generations.map((g) => ({
                    key: String(g),
                    label: `${g}期`,
                    on: generation === g,
                    onSelect: () => setGeneration(g),
                  })),
                ],
              },
              {
                label: "1ジャン",
                options: [
                  { key: "all", label: "すべて", on: genreId === null, onSelect: () => setGenreId(null) },
                  ...GENRES.map((g) => ({
                    key: g.code,
                    label: g.code,
                    on: genreId === g.id,
                    onSelect: () => setGenreId(g.id),
                  })),
                ],
              },
            ]}
          />
        </div>

        {filtered.length === 0 ? (
          <p className="py-6 text-center text-[15px] text-[var(--muted)]">
            該当するユーザーがいません
          </p>
        ) : (
          // 期ごとに見出しで区切る (新しい期が上。v1.42)
          <div className="space-y-4">
            {groupByGeneration(filtered).map(([gen, members]) => (
              <section key={gen} aria-label={`${gen}期`}>
                <h3 className="sticky top-0 z-10 flex items-baseline gap-2 bg-[var(--background)] px-1 pb-1.5 pt-1">
                  <span className="text-[15px] font-semibold tabular-nums">{gen}期</span>
                  <span className="text-[13px] tabular-nums text-[var(--muted)]">{members.length}人</span>
                </h3>
          <ul className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--cell)]">
            {members.map((user) => (
              <li key={user.userId}>
                <button
                  type="button"
                  onClick={() =>
                    setExpanded((prev) =>
                      prev === user.userId ? null : user.userId,
                    )
                  }
                  aria-expanded={expanded === user.userId}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left active:bg-[var(--fill)]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px]">
                      {user.username}
                    </span>
                    <span className="block text-[13px] text-[var(--muted)]">
                      {user.generation}期 /{" "}
                      {GENRE_BY_ID.get(user.mainGenreId)?.code ?? "-"}
                    </span>
                  </span>
                  <RoleBadge role={user.role} isOrganizer={user.isOrganizer} />
                  {user.passkeyCount !== undefined ? (
                    <span className="shrink-0 rounded-full bg-[var(--fill)] px-2 py-1 text-[12px] text-[var(--muted)]">
                      パスキー {user.passkeyCount}件
                    </span>
                  ) : null}
                  {user.userId === currentUserId ? (
                    <span className="shrink-0 text-[12px] text-[var(--muted)]">自分</span>
                  ) : null}
                  <svg
                    aria-hidden
                    viewBox="0 0 24 24"
                    width="14"
                    height="14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`shrink-0 text-[var(--muted)] transition-transform duration-200 ease-[var(--ease-smooth)] ${
                      expanded === user.userId ? "rotate-90" : ""
                    }`}
                  >
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </button>

                {expanded === user.userId ? (
                  <EditPanel
                    user={user}
                    isSelf={user.userId === currentUserId}
                    onError={setError}
                    onNotice={setNotice}
                    onSaved={(next) => {
                      replaceUser(next);
                      setExpanded(null);
                    }}
                    onDeleted={() => {
                      setUsers((prev) =>
                        prev.filter((u) => u.userId !== user.userId),
                      );
                      setExpanded(null);
                    }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
              </section>
            ))}
          </div>
        )}
      </section>

    </main>
  );
}

/** 期ごとにまとめる。新しい期が上、期の中はユーザーID順 */
function groupByGeneration(list: AdminUser[]): [number, AdminUser[]][] {
  const map = new Map<number, AdminUser[]>();
  for (const user of list) {
    (map.get(user.generation) ?? map.set(user.generation, []).get(user.generation)!).push(user);
  }
  return [...map.entries()]
    .sort(([a], [b]) => b - a)
    .map(([gen, members]) => [gen, members.sort((x, y) => x.username.localeCompare(y.username, "ja"))]);
}

function RoleBadge({ role, isOrganizer }: { role: Role; isOrganizer?: boolean }) {
  // OB は名簿に残り続けるので、現役と一目で区別が付く必要がある (SPEC §3.6)。
  // 色の付いた文字だけにする (枠で囲んだ札にしない。v1.39)。メンバーは出さない。
  // 閲覧のみ (v1.30) は灰色にして、名簿に居ても数に入らない人だと分かるようにする
  if (role === "member" && !isOrganizer) return null;
  const color =
    role === "ob"
      ? "text-[var(--ob)]"
      : role === "viewer"
        ? "text-[var(--muted)]"
        : role === "admin"
          ? "text-[var(--accent)]"
          : "text-[var(--info)]";

  return (
    <span className={`shrink-0 text-[12px] font-semibold ${color}`}>
      {roleLabel({ role, is_organizer: isOrganizer })}
    </span>
  );
}

/**
 * 1人分の編集 (SPEC §6.5 / §6.5.1)
 *
 * 期・1ジャン・表示名のどれを変えても username が変わるため、
 * **変更後のログインIDを出したうえで確認を取る**。本人へ伝えるのは admin の仕事。
 */
function EditPanel({
  user,
  isSelf,
  onError,
  onNotice,
  onSaved,
  onDeleted,
}: {
  user: AdminUser;
  isSelf: boolean;
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
  onSaved: (next: AdminUser) => void;
  onDeleted: () => void;
}) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [generation, setGeneration] = useState(String(user.generation));
  const [mainGenreId, setMainGenreId] = useState(user.mainGenreId);
  const [role, setRole] = useState<Role>(user.role);
  const [organizer, setOrganizer] = useState(user.isOrganizer ?? false);
  const [pending, setPending] = useState(false);
  /** 発行した仮パスワード。画面から離れると読めなくなるので消さずに出しておく */
  const [tempPassword, setTempPassword] = useState<string | null>(null);

  const generationNumber = Number(generation);
  const valid =
    displayName.trim().length > 0 &&
    Number.isInteger(generationNumber) &&
    generationNumber >= 1 &&
    generationNumber <= 99;

  // 入力途中で組み立てられないときは現在のIDを出しておく (欄が空になるのを避ける)
  const nextUsername = valid
    ? buildUsernameFromGenreId(generationNumber, mainGenreId, displayName)
    : user.username;

  // オーガナイザーは現役だけ (§3.9)。OB・閲覧のみへ移すと外れる
  const organizerAvailable = user.isOrganizer !== undefined && isActiveMember(role);
  const nextOrganizer = organizerAvailable && organizer;

  const patch = changedFields(user, {
    displayName: displayName.trim(),
    generation: generationNumber,
    mainGenreId,
    role,
    isOrganizer: organizerAvailable ? organizer : undefined,
  });
  const changed = Object.keys(patch).length > 0;

  async function save() {
    if (!valid) {
      onError("名前と期を正しく入力してください。");
      return;
    }

    const graduating = role === "ob" && user.role !== "ob";
    const toViewer = role === "viewer" && user.role !== "viewer";
    const restoring = user.role === "ob" && role !== "ob" && role !== "viewer";

    const lines = [`${user.username} の情報を変更します。`];
    if (nextUsername !== user.username) {
      lines.push(
        `\n変更後のログインIDは「${nextUsername}」になります。\n本人へ必ず連絡してください。`,
      );
    }
    if (graduating) {
      lines.push(
        "\nOB/OGへ移行すると、この人の未来の空き申請と公式練・スタ練の出欠が削除され、" +
          "サブジャンルの設定が消えます。ナンバー所属・過去の履歴・購読URLは残ります。",
      );
      if (user.role === "coordinator" || user.role === "admin") {
        lines.push(`\n同時に${ROLE_LABELS[user.role]}の権限も外れます。`);
      }
    }
    if (toViewer) {
      lines.push(
        "\n閲覧のみにすると、全体カレンダー・ナンバー・マイカレンダーは見られますが、" +
          "書き込み(空き申請・出欠・鍵の連絡・連絡欄・ナンバーの作成など)は一切できなくなります。" +
          "\n名簿・出欠の参加者・通知の宛先からも外れます。" +
          "\nこの人の未来の空き申請・出欠とサブジャンルの設定は削除されます。",
      );
      if (user.role === "coordinator" || user.role === "admin") {
        lines.push(`\n同時に${ROLE_LABELS[user.role]}の権限も外れます。`);
      }
    }
    if (restoring) {
      lines.push(
        "\n現役へ戻すと公式練・空き部屋・鍵の画面が再び見えるようになります。" +
          "削除済みの申請・出欠は戻りません。",
      );
    }
    if (nextOrganizer && !user.isOrganizer) {
      lines.push(
        "\nオーガナイザーにすると、イベントと締切の登録・編集・削除と、" +
          "バトル・セッション会の空き申請ができるようになります。",
      );
    }
    if (!nextOrganizer && user.isOrganizer) {
      lines.push("\nオーガナイザーの権限が外れます。登録済みのイベントや申請は残ります。");
    }
    if (!await confirmAction(lines.join("\n"))) return;

    setPending(true);
    onError(null);
    onNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${user.userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(body.error ?? "更新に失敗しました。");
        return;
      }

      onSaved({
        userId: user.userId,
        username: body.username,
        generation: body.generation,
        mainGenreId: body.mainGenreId,
        displayName: body.displayName,
        role: body.role,
        isOrganizer: body.isOrganizer,
        passkeyCount: user.passkeyCount,
      });
      onNotice(
        body.username === user.username
          ? `${body.username} を更新しました`
          : `更新しました。新しいログインIDは「${body.username}」です。本人へ伝えてください`,
      );
      if (body.warning) onError(body.warning);
    } finally {
      setPending(false);
    }
  }

  async function resetPassword() {
    if (
      !await confirmAction(
        `${user.username} の仮パスワードを発行します。\n` +
          "今のパスワードは使えなくなります。発行した文字列は本人へ伝えてください。",
      )
    ) {
      return;
    }

    setPending(true);
    onError(null);
    onNotice(null);
    try {
      const res = await fetch(
        `/api/admin/users/${user.userId}/reset-password`,
        { method: "POST" },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(body.error ?? "仮パスワードを発行できませんでした。");
        return;
      }
      setTempPassword(body.password);
      onNotice(`${body.username} の仮パスワードを発行しました`);
      if (body.warning) onError(body.warning);
    } finally {
      setPending(false);
    }
  }

  async function removeUser() {
    // 確認を2段にする。ロールの変更と違って元に戻せないため
    if (
      !await confirmAction(
        `${user.username} を削除します。\n` +
          "この人の申請・出欠・ナンバー所属・購読URLもすべて消え、元に戻せません。\n\n" +
          "卒業する人ならOB/OGへの移行を使ってください。",
      )
    ) {
      return;
    }
    if (window.prompt("削除するには「削除」と入力してください") !== "削除") {
      return;
    }

    setPending(true);
    onError(null);
    onNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${user.userId}/delete`, {
        method: "POST",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(body.error ?? "削除できませんでした。");
        return;
      }
      onNotice(`${body.username} を削除しました`);
      onDeleted();
      if (body.warning) onError(body.warning);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-[var(--separator)] px-4 py-4">
      <Field label="名前">
        <input
          type="text"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          className={inputClass}
        />
      </Field>

      <div className="flex gap-3">
        <div className="w-24 shrink-0">
          <Field label="期">
            <input
              type="text"
              inputMode="numeric"
              value={generation}
              onChange={(e) => setGeneration(e.target.value)}
              className={inputClass}
            />
          </Field>
        </div>
        <div className="flex-1">
          <Field label="1ジャン">
            <select
              value={mainGenreId}
              onChange={(e) => setMainGenreId(Number(e.target.value))}
              className={inputClass}
            >
              {GENRES.map((genre) => (
                <option key={genre.id} value={genre.id}>
                  {genre.code}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      <Field
        label="権限"
        hint={
          isSelf
            ? "自分の権限は変えられません。3役が誰もいなくなるのを防ぐためです。"
            : "OB/OGにすると、公式練・空き部屋・鍵の画面が見えなくなります。閲覧のみは全部見られますが、書き込みはできず名簿にも載りません。"
        }
      >
        <select
          value={role}
          disabled={isSelf}
          onChange={(e) => setRole(e.target.value as Role)}
          className={`${inputClass} disabled:opacity-50`}
        >
          {(["member", "coordinator", "admin", "ob", "viewer"] as const).map((value) => (
            <option key={value} value={value}>
              {ROLE_LABELS[value]}
            </option>
          ))}
        </select>
      </Field>

      {organizerAvailable ? (
        <div className="flex min-h-11 items-center justify-between gap-3">
          <span className="text-[16px]">{ORGANIZER_LABEL}</span>
          <Switch label={ORGANIZER_LABEL} checked={organizer} onChange={setOrganizer} disabled={pending} />
        </div>
      ) : null}

      <p className="text-[13px] text-[var(--muted)]">
        変更後のログインID:{" "}
        <strong className="font-mono">{nextUsername}</strong>
      </p>

      <button
        type="button"
        onClick={save}
        disabled={pending || !changed || !valid}
        className={secondaryButtonClass}
      >
        {pending ? "保存中…" : "保存する"}
      </button>

      <div className="space-y-2 border-t border-[var(--border)] pt-3">
        <PasskeyRecoveryControl userId={user.userId} username={user.username} />
        <button
          type="button"
          onClick={resetPassword}
          disabled={pending}
          className={secondaryButtonClass}
        >
          仮パスワードを発行する
        </button>

        {tempPassword ? (
          <div className="rounded-lg border border-[var(--foreground)] px-3 py-2">
            <p className="text-[13px] text-[var(--muted)]">
              仮パスワード(この画面でしか見られません。本人に伝えてください)
            </p>
            <p className="select-all font-mono text-lg font-bold">
              {tempPassword}
            </p>
          </div>
        ) : null}

        {/* 削除は取り返しがつかないので、他の操作と色でも分けておく */}
        <button
          type="button"
          onClick={removeUser}
          disabled={pending || isSelf}
          className="w-full rounded-lg border border-[var(--accent)] px-4 py-3 text-base font-medium text-[var(--accent)] disabled:opacity-50"
        >
          このアカウントを削除する
        </button>
        <p className="text-[13px] text-[var(--muted)]">
          卒業した人は、削除ではなくOB/OGへ移してください。削除は誤登録の整理用で、活動の記録があるアカウントは消せません。
        </p>
      </div>
    </div>
  );
}

/**
 * 期を指定した一括OB化 (SPEC §6.5 / §3.6)
 *
 * 卒業のたびに数十人を1人ずつ触るのは現実的でないので、期でまとめて移行する。
 * **現役だけを対象にする** — 既にOBの人を含めても何も起きないが、
 * 「N人を移行します」の数が実態とずれると確認の意味が無くなる。
 */
function BulkGraduateSection({
  users,
  currentUserId,
  onError,
  onNotice,
  onGraduated,
}: {
  users: AdminUser[];
  currentUserId: string;
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
  onGraduated: (userIds: string[]) => void;
}) {
  const [generation, setGeneration] = useState<string>("");
  const [pending, setPending] = useState(false);

  // 現役だけ。閲覧のみ (v1.30) は外す — 引退した人を先に閲覧のみにしておくと、
  // その代を一括でOB化しても閲覧のみのまま残る (API 側でも外している)
  const generations = [
    ...new Set(
      users.filter((u) => isActiveMember(u.role)).map((u) => u.generation),
    ),
  ].sort((a, b) => a - b);

  const targets = users.filter(
    (u) =>
      isActiveMember(u.role) &&
      String(u.generation) === generation &&
      u.userId !== currentUserId,
  );

  async function graduate() {
    const names = targets.map((t) => t.username).join("\n");
    if (
      !await confirmAction(
        `${generation}期の${targets.length}人をOB/OGへ移行します。\n\n${names}\n\n` +
          "全員の未来の空き申請と公式練・スタ練の出欠が削除され、サブジャンルの設定が消えます。\n" +
          "ナンバー所属・過去の履歴・購読URLは残ります。",
      )
    ) {
      return;
    }

    setPending(true);
    onError(null);
    onNotice(null);
    try {
      const res = await fetch("/api/admin/users/bulk-graduate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userIds: targets.map((t) => t.userId) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(body.error ?? "移行に失敗しました。");
        return;
      }
      onGraduated(targets.map((t) => t.userId));
      onNotice(`${body.updated}人をOB/OGへ移行しました`);
      if (body.warning) onError(body.warning);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl bg-[var(--cell)] p-4" data-tour="admin-graduate">
      <h2 className="text-[17px] font-semibold">卒業処理(一括OB化)</h2>
      <p className="text-[13px] text-[var(--muted)]">
        ナンバーと購読URLは、OB/OGになっても使えます。
      </p>

      <div className="flex gap-2">
        <select
          value={generation}
          onChange={(e) => setGeneration(e.target.value)}
          className={`${inputClass} mt-0 flex-1`}
        >
          <option value="">期を選ぶ</option>
          {generations.map((g) => (
            <option key={g} value={g}>
              {g}期
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={graduate}
          disabled={pending || targets.length === 0}
          className="shrink-0 rounded-lg bg-[var(--fill)] px-3 text-[15px] font-semibold text-[var(--tint)] disabled:opacity-40"
        >
          {targets.length}人を移行
        </button>
      </div>
    </section>
  );
}

/**
 * 名簿の検索 (v1.68)。ユーザーID (期・1ジャン・名前) と名前に、大文字小文字を問わず当てる。
 * 空白で区切ると全部を含む人 (例:「25 break」)
 */
function matchesQuery(user: AdminUser, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = `${user.username} ${user.displayName} ${user.generation}期`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}
