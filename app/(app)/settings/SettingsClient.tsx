"use client";

import Link from "next/link";

import { PasskeySection } from "./PasskeySection";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  ErrorMessage,
  Field,
  fillButtonClass,
  inputClass,
  mediumButtonClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import {
  GENRES,
  GENRE_BY_ID,
  ROLE_LABELS,
  canOrganize,
  isActiveMember,
  roleLabel,
} from "@/lib/constants";
import { dbErrorMessage } from "@/lib/error-message";
import { createClient } from "@/lib/supabase/client";
import {
  THEME_HINTS,
  THEME_LABELS,
  applyTheme,
  readStoredTheme,
  storeTheme,
  type Theme,
} from "@/lib/theme";
import type { Profile } from "@/lib/types";

import { SettingsGroup } from "@/components/SettingsGroup";
import { Sheet } from "@/components/Sheet";
import { splitMemberName } from "@/lib/member-name";

import { HomeLayoutSection } from "./HomeLayoutSection";
import { PushSection } from "./PushSection";

/**
 * 設定画面の操作部 (SPEC.md §6.4.1)
 *
 * サブジャンルは RLS の範囲内なのでブラウザから直接 upsert / delete する。
 * 購読トークンは RLS ポリシーが無く触れないため、再発行だけサーバー API を叩く。
 */
/** 自分の行に出す役割の短い名前 (Figma B3「3役」) */
const ROLE_SHORT: Record<Profile["role"], string> = {
  ob: "OB/OG",
  member: "",
  coordinator: "折衝",
  admin: "3役",
  viewer: "閲覧のみ",
};

export function SettingsClient({
  profile,
  initialToken,
  initialSubgenre2,
  initialSubgenre3,
  baseUrl,
  vapidPublicKey,
}: {
  profile: Profile;
  initialToken: string | null;
  initialSubgenre2: number | null;
  initialSubgenre3: number | null;
  baseUrl: string;
  /** 空文字なら通知が未設定の環境。PushSection が「非対応」として扱う */
  vapidPublicKey: string;
}) {
  const router = useRouter();
  const [token, setToken] = useState(initialToken);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const httpsUrl = token ? `${baseUrl}/api/cal/${token}` : null;
  const webcalUrl = httpsUrl?.replace(/^https?:\/\//, "webcal://") ?? null;

  async function regenerate() {
    if (
      !await confirmAction(
        "購読URLを再発行しますか?\n古いURLは即座に使えなくなるため、カレンダーアプリへの再登録が必要です。",
      )
    ) {
      return;
    }
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/cal/regenerate", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "再発行に失敗しました。");
        return;
      }
      setToken(body.token);
      setNotice("購読URLを再発行しました。カレンダーアプリに登録し直してください");
    } finally {
      setPending(false);
    }
  }

  async function logout() {
    setPending(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.refresh();
    router.push("/login");
  }

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-3">
      <h1 className="text-[34px] font-bold leading-tight">設定</h1>

      {/* 自分 (Figma B3): 頭文字の丸・名前・期とジャンルと役割。押すと名前を変えられる (v1.68) */}
      <ProfileCard profile={profile} />

      <ErrorMessage>{error}</ErrorMessage>
      {notice ? (
        <p className="rounded-lg bg-[var(--surface)] px-3 py-2 text-[15px]">
          {notice}
        </p>
      ) : null}

      {/* カードを2列に並べる (v1.31.11)。押すと下から窓が開く */}
      <div className="grid grid-cols-2 gap-2.5">
      <SettingsGroup
        title="アカウント"
        icon="account"
        summary={profile.username}
        hint="期・1ジャンを直したいときは、管理者に頼んでください。"
      >
        <dl className="space-y-1.5 text-[15px]">
          <div className="flex gap-3">
            <dt className="w-24 shrink-0 text-[var(--muted)]">ユーザーID</dt>
            <dd>{profile.username}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-24 shrink-0 text-[var(--muted)]">期</dt>
            <dd>{profile.generation}期</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-24 shrink-0 text-[var(--muted)]">1ジャン</dt>
            <dd>{GENRE_BY_ID.get(profile.main_genre_id)?.code ?? "-"}</dd>
          </div>
        </dl>
      </SettingsGroup>

      {/*
        OB と閲覧のみ (v1.30) には表示しない: 公式練の参加者を決める設定で、
        どちらも参加者に載らないため (SPEC §6.4.1)
      */}
      <PasskeySection active={isActiveMember(profile.role)} username={profile.username} />

      {isActiveMember(profile.role) ? (
        <SubgenreSection
          userId={profile.user_id}
          mainGenreId={profile.main_genre_id}
          initial2={initialSubgenre2}
          initial3={initialSubgenre3}
          onError={setError}
          onNotice={setNotice}
        />
      ) : null}

      {/*
        自分のカレンダーアプリへの登録 (§6.4.1 / v1.30 §6.7.9)。
        **URL を見せる前にボタンで登録できるようにした。** URL をコピーして
        貼る手順は、Google カレンダーのアプリからは行えず(ブラウザが要る)、
        やり方が分からないまま止まっている人が多かった。
      */}
      <SettingsGroup
        title="カレンダーに追加"
        icon="calendar"
        summary="iPhone・Google"
        tour="subscribe"
        hint={
          <ul className="space-y-1.5">
            <li>自分の練習・ナンバー・イベント・締切が、普段使っているカレンダーに自動で入り続けます。</li>
            <li>iPhone は押すと「照会カレンダーを追加」と出るので「照会」を押すだけです。</li>
            <li>
              Google カレンダーは<strong>アプリからは追加できません</strong>。ボタンを押すと
              ブラウザで開くので、ログインして「追加」を押してください。
            </li>
            <li>Google カレンダーは反映が半日〜1日遅れることがあります。</li>
          </ul>
        }
      >

        {httpsUrl && webcalUrl ? (
          <div className="space-y-2">
            <a href={webcalUrl} className={`${primaryButtonClass} gap-2`}>
              iPhone / Mac のカレンダーに追加
            </a>
            <a
              href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={fillButtonClass}
            >
              Google カレンダーに追加
            </a>
          </div>
        ) : (
          <p className="text-[15px] text-[var(--muted)]">
            購読URLがまだありません
          </p>
        )}

        {/*
          TimeTree は購読URLを直接は読めず、スマホの標準カレンダーに入った予定を表示する
          (§6.4.1)。手順は TimeTree の公式ヘルプ (2026/10/22 更新) から。実機では未確認
        */}
        <details className="rounded-lg bg-[var(--fill)] p-3 text-[15px]">
          <summary className="cursor-pointer font-medium">TimeTree で見る</summary>
          <div className="mt-3 space-y-3">
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>上のボタンで iPhone か Google のカレンダーに追加する</li>
              <li>
                スマホの設定で、TimeTree にカレンダーへのアクセスを許可する(iPhone は「フルアクセス」)
              </li>
              <li>TimeTree の左下のカレンダーを開き、右上の切り替えボタンから絞り込みの設定を開く</li>
              <li>追加したカレンダーをオンにして保存する</li>
            </ol>
            <p className="text-[var(--muted)]">
              見えるのは自分だけです。共有カレンダーのメンバーには見えず、Web版の TimeTree にも出ません。
            </p>
            <p className="text-[var(--muted)]">
              TimeTree の公式ヘルプをもとにした手順で、実機ではまだ確かめていません。
            </p>
          </div>
        </details>

        <details className="rounded-lg bg-[var(--fill)] p-3 text-[15px]">
          <summary className="cursor-pointer font-medium">
            URL を直接使う・再発行する
          </summary>
          <div className="mt-3 space-y-3">
            <p className="text-[var(--muted)]">
              <strong>URLは他人に教えないでください。</strong>知っている人は予定を見られます。
            </p>
            {httpsUrl && webcalUrl ? (
              <>
                <UrlRow label="https" url={httpsUrl} />
                <UrlRow label="webcal" url={webcalUrl} />
              </>
            ) : null}
            <button
              type="button"
              onClick={regenerate}
              disabled={pending}
              className={secondaryButtonClass}
            >
              購読URLを再発行する
            </button>
          </div>
        </details>
      </SettingsGroup>

      {/*
        通知は現役だけに配る (練習日程・鍵はどちらも OB に関係が無い。SPEC §6.6)。
        受け取れないのに設定欄だけあると、オンにしても何も来ない状態になる。
        閲覧のみ (v1.30) も宛先に入らないので同じく出さない
      */}
      {isActiveMember(profile.role) ? (
        <PushSection vapidPublicKey={vapidPublicKey} />
      ) : null}

      {/* OB はホームの欄がカレンダーだけなので出さない (§6.7.13 / v1.31.6) */}
      {profile.role !== "ob" ? (
        <HomeLayoutSection showStaff={canOrganize(profile)} />
      ) : null}

      <ThemeSection />

      {/*
        **設定の中では一番下** (v1.18.1)。日常的に使うのは通知やテーマで、
        ここは今の権限を見るだけの欄 (v1.68 で合言葉はやめた)。OB と閲覧のみには出さない。
      */}
      {isActiveMember(profile.role) ? (
        <RoleSection profile={profile} />
      ) : null}

      </div>

      {/* ログアウトは設定ではなく操作なので、すべての後ろに置く。白い丸い板に赤い文字 (Figma B3) */}
      <div className="pt-1">
        <button
          type="button"
          onClick={logout}
          disabled={pending}
          className="flex h-[52px] w-full items-center justify-center rounded-full bg-[var(--cell)] text-[17px] font-medium text-[var(--danger-fg)] active:opacity-70 disabled:opacity-40"
        >
          ログアウト
        </button>
      </div>
    </main>
  );
}

/**
 * 表示テーマの切り替え (SPEC §6.4.1 / §12 / v1.13)
 *
 * 選択は端末ごとの好みなので localStorage に持ち、DBには入れない。
 * 保存と同時に `<html data-theme>` を書き換えるので、押した瞬間に切り替わる。
 *
 * 初期値は**マウント後に読む**。サーバーは localStorage を見られないため、
 * 描画時に選択状態を決めるとハイドレーションがずれる。
 */
function ThemeSection() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(readStoredTheme());
  }, []);

  function select(next: Theme) {
    applyTheme(next);
    storeTheme(next);
    setTheme(next);
  }

  /*
   * **押す前にどうなるか分かるように、小さな見本を並べる** (v1.30 §6.7.8)。
   * 「ライトモード」「ダークモード」と文字だけ並べていたときは、
   * どこで切り替えるのか自体に気付かれていなかった。iOS の「画面表示と明るさ」と同じ形。
   */
  return (
    <SettingsGroup
      title="外観モード"
      icon="theme"
      summary={theme ? THEME_LABELS[theme] : null}
      tour="theme"
      hint={
        <>
          {theme ? THEME_HINTS[theme] : ""}
          この端末だけの設定です。
        </>
      }
    >
      <div role="radiogroup" aria-label="表示テーマ" className="grid grid-cols-3 gap-3">
        {(["system", "light", "dark"] as const).map((value) => {
          const selected = theme === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => select(value)}
              className="flex flex-col items-center gap-2"
            >
              <ThemePreview kind={value} selected={selected} />
              <span className="text-[15px] font-medium">{THEME_LABELS[value]}</span>
              <span
                aria-hidden
                className={`grid h-[22px] w-[22px] place-items-center rounded-full border-2 ${
                  selected
                    ? "border-[var(--tint)] bg-[var(--tint-solid)]"
                    : "border-[var(--border)]"
                }`}
              >
                {selected ? (
                  <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
                    <path
                      d="M2.5 6.2l2.3 2.3 4.7-5"
                      fill="none"
                      stroke="#fff"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </SettingsGroup>
  );
}

/** テーマの見本。小さな画面に、文字の行とカレンダーのマスを描く */
function ThemePreview({ kind, selected }: { kind: Theme; selected: boolean }) {
  const light = { bg: "#ffffff", fg: "#1f2933", sub: "#e2e8f0", accent: "#C0392B" };
  const dark = { bg: "#22272e", fg: "#e6edf3", sub: "#444c56", accent: "#f08379" };
  const screen = (c: typeof light) => (
    <>
      <rect width="60" height="96" fill={c.bg} />
      <rect x="8" y="10" width="26" height="5" rx="2.5" fill={c.fg} />
      <rect x="8" y="22" width="44" height="30" rx="4" fill={c.sub} />
      <rect x="12" y="27" width="10" height="4" rx="1.5" fill={c.accent} />
      <rect x="8" y="58" width="44" height="6" rx="3" fill={c.sub} />
      <rect x="8" y="68" width="34" height="6" rx="3" fill={c.sub} />
    </>
  );
  return (
    <svg
      viewBox="0 0 60 96"
      className={`w-full max-w-[72px] overflow-hidden rounded-[10px] ${
        selected
          ? "ring-2 ring-[var(--tint)] ring-offset-2 ring-offset-[var(--background)]"
          : "ring-1 ring-[var(--border)]"
      }`}
      aria-hidden
    >
      <defs>
        <clipPath id="theme-half">
          <polygon points="0,0 60,0 0,96" />
        </clipPath>
      </defs>
      {kind === "light" ? screen(light) : null}
      {kind === "dark" ? screen(dark) : null}
      {kind === "system" ? (
        <>
          {screen(dark)}
          <g clipPath="url(#theme-half)">{screen(light)}</g>
        </>
      ) : null}
    </svg>
  );
}

function UrlRow({ label, url }: { label: string; url: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // クリップボードが使えない環境では手動選択してもらう
    }
  }

  return (
    <div>
      <p className="text-[13px] font-medium text-[var(--muted)]">{label}</p>
      <div className="mt-1 flex gap-2">
        <input
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className={`${inputClass} mt-0 font-mono text-[13px]`}
        />
        <button
          type="button"
          onClick={copy}
          className={mediumButtonClass}
        >
          {copied ? "コピー済" : "コピー"}
        </button>
      </div>
    </div>
  );
}

/**
 * 今の権限と、運営の画面への入口 (SPEC §6.4.1 / §3.4 / §7)
 *
 * v1.68 で合言葉による権限の追加はやめた (Haru「合言葉はやめよう」)。
 * 役割は3役が管理画面で付ける。ここは今の権限を見せるだけ。
 */
function RoleSection({ profile }: { profile: Profile }) {
  return (
    <SettingsGroup
      title="権限"
      icon="crown"
      summary={roleLabel(profile, ROLE_SHORT) || ROLE_LABELS[profile.role]}
      hint="折衝・3役・オーガナイザーの権限は、3役が管理画面で付けます。"
    >
      {/* 運営の画面は運営のまとめから開く (v1.67) */}
      {canOrganize(profile) ? (
        <Link href="/staff" className={secondaryButtonClass}>
          運営の画面を開く
        </Link>
      ) : null}
    </SettingsGroup>
  );
}

/**
 * 2ジャン / 3ジャン の設定 (SPEC §6.4.1)
 * 1ジャンとの重複は不可、空も可。変更は即保存。
 */
function SubgenreSection({
  userId,
  mainGenreId,
  initial2,
  initial3,
  onError,
  onNotice,
}: {
  userId: string;
  mainGenreId: number;
  initial2: number | null;
  initial3: number | null;
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
}) {
  const [values, setValues] = useState<Record<2 | 3, number | null>>({
    2: initial2,
    3: initial3,
  });
  const [pending, setPending] = useState(false);

  async function save(slot: 2 | 3, raw: string) {
    const genreId = raw ? Number(raw) : null;
    const other = slot === 2 ? values[3] : values[2];

    if (genreId !== null && genreId === mainGenreId) {
      onError("1ジャンと同じジャンルは選べません。");
      return;
    }
    if (genreId !== null && genreId === other) {
      onError("2ジャンと3ジャンに同じジャンルは選べません。");
      return;
    }

    setPending(true);
    onError(null);
    onNotice(null);

    const supabase = createClient();
    const { error } =
      genreId === null
        ? await supabase
            .from("user_subgenres")
            .delete()
            .eq("user_id", userId)
            .eq("slot", slot)
        : await supabase
            .from("user_subgenres")
            .upsert(
              { user_id: userId, slot, genre_id: genreId },
              { onConflict: "user_id,slot" },
            );

    setPending(false);

    if (error) {
      onError(dbErrorMessage("保存に失敗しました", error));
      return;
    }

    setValues((prev) => ({ ...prev, [slot]: genreId }));
    onNotice("サブジャンルを保存しました");
  }

  return (
    <SettingsGroup
      title="サブジャンル"
      icon="genre"
      anchor="genre"
      summary={[values[2], values[3]]
        .map((id) => (id ? GENRE_BY_ID.get(id)?.code : null))
        .filter(Boolean)
        .join("・") || "なし"}
      hint="選んだジャンルの公式練が自分の予定に入ります。変えると今日から先の予定にだけ反映され、昨日までの予定は残ります。"
    >
      {([2, 3] as const).map((slot) => (
        <Field key={slot} label={`${slot}ジャン`}>
          <select
            className={inputClass}
            value={values[slot] ?? ""}
            disabled={pending}
            onChange={(e) => save(slot, e.target.value)}
          >
            <option value="">設定しない</option>
            {GENRES.filter((g) => g.id !== mainGenreId).map((genre) => (
              <option key={genre.id} value={genre.id}>
                {genre.code}
              </option>
            ))}
          </select>
        </Field>
      ))}
      {/* 変えると過去の練習が消えるのでは、と迷わないように (§6.4.1 / v1.36) */}
      <p className="text-[14px] text-[var(--muted)]">今日から先の予定に反映されます。</p>
    </SettingsGroup>
  );
}

/**
 * 設定の上の「自分」の枠 (Figma B3 / SPEC §6.4.1 / v1.68)
 *
 * 押すと名前を変える窓が開く。名前を変えるとユーザーID
 * (`{期}{1ジャン}{名前}`) も変わるので、窓の中で新しいIDを先に見せる。
 * 期と1ジャンは本人では変えず、3役に頼む (アカウントの説明と同じ)。
 */
function ProfileCard({ profile }: { profile: Profile }) {
  const router = useRouter();
  const current = splitMemberName(profile.username).name;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(current);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const trimmed = name.trim();
  const genreCode = GENRE_BY_ID.get(profile.main_genre_id)?.code ?? "";
  const nextUsername = `${profile.generation}${genreCode}${trimmed}`;
  const unchanged = trimmed === current;

  function openSheet() {
    setName(current);
    setError(null);
    setOpen(true);
  }

  async function save() {
    if (!trimmed || unchanged || pending) return;
    setPending(true);
    setError(null);
    const res = await fetch("/api/me/name", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: trimmed }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as
      | { username?: string; error?: string }
      | null;
    setPending(false);
    if (!res || !res.ok) {
      setError(body?.error ?? "名前を変えられませんでした。通信を確かめてください。");
      return;
    }
    setOpen(false);
    setSaved(body?.username ?? nextUsername);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={openSheet}
        aria-label={`${current} 名前を変える`}
        className="flex w-full items-center gap-4 rounded-[22px] bg-[var(--cell)] px-4 py-4 text-left active:opacity-70"
      >
        <span
          aria-hidden
          className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-[var(--tint-soft)] text-[22px] font-bold text-[var(--tint)]"
        >
          {current.slice(0, 1)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[22px] font-bold leading-tight">
            {current}
          </span>
          <span className="block truncate text-[15px] text-[var(--muted)]">
            {[
              `${profile.generation}期 ${genreCode}`.trim(),
              roleLabel(profile, ROLE_SHORT),
            ]
              .filter(Boolean)
              .join("・")}
          </span>
        </span>
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          aria-hidden
          className="shrink-0 text-[var(--muted)]"
        >
          <path
            d="M9 5l7 7-7 7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {saved ? (
        <p className="rounded-lg bg-[var(--surface)] px-3 py-2 text-[15px]">
          名前を変えました。新しいユーザーIDは「{saved}」です。
        </p>
      ) : null}

      {open ? (
        <Sheet
          title="名前を変える"
          onClose={() => setOpen(false)}
          footer={
            <button
              type="button"
              onClick={save}
              disabled={!trimmed || unchanged || pending}
              className="h-[50px] w-full rounded-[14px] bg-[var(--tint)] text-[17px] font-semibold text-white disabled:opacity-40"
            >
              {pending ? "保存しています" : "保存"}
            </button>
          }
        >
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label className="block">
              <span className="mb-1 block text-[15px] text-[var(--muted)]">名前</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={20}
                autoFocus
                autoComplete="nickname"
                className="h-[48px] w-full rounded-[12px] bg-[var(--cell)] px-3 text-[17px]"
              />
            </label>
            <p className="text-[15px] text-[var(--muted)]">
              ユーザーIDも「{trimmed ? nextUsername : "-"}」に変わります。パスキーはそのまま使えます。
            </p>
            <ErrorMessage>{error}</ErrorMessage>
          </form>
        </Sheet>
      ) : null}
    </>
  );
}
