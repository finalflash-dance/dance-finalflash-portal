"use client";

import Image from "next/image";
import { useState } from "react";

import { PasskeyBrowserNotice, PasskeyGlyph } from "@/components/PasskeyAction";
import { PasskeyCreating, usePasskeyCreation } from "@/components/PasskeyCreate";
import { Sheet } from "@/components/Sheet";
import { ErrorMessage, pillButtonClass } from "@/components/ui";
import iconImage from "@/assets/icon-source.jpg";
import { usePasskeyBrowser } from "@/lib/auth/passkey-browser";
import { buildUsername } from "@/lib/auth/username";
import { GENRES } from "@/lib/constants";

/**
 * 参加の画面 (Figma A2・A2b)。名前・期・1ジャン・2ジャン・3ジャンを行で選び、
 * 下に表示名と自分の行の見本。「パスキーを作って登録」で会員を作り、
 * そのまま端末にパスキーを作る (A3)。パスワードと合言葉は無い。
 */
export function JoinForm({
  token,
  until,
  generationChoices,
}: {
  token: string;
  until: string;
  /** 期の候補 (現役の期と、その次の期。新しい順) */
  generationChoices: number[];
}) {
  const browser = usePasskeyBrowser();
  const { phase, error, start, retry, setName } = usePasskeyCreation();
  const [displayName, setDisplayName] = useState("");
  const [generation, setGeneration] = useState(generationChoices[0] ? String(generationChoices[0]) : "");
  const [otherGeneration, setOtherGeneration] = useState(generationChoices.length === 0);
  const [mainGenreId, setMainGenreId] = useState("");
  const [sub2, setSub2] = useState("");
  const [sub3, setSub3] = useState("");
  const [subOpen, setSubOpen] = useState(false);

  const genreCode = GENRES.find((g) => String(g.id) === mainGenreId)?.code;
  const name = displayName.trim();
  const username = generation && genreCode && name ? buildUsername(Number(generation), genreCode, name) : null;
  const subLabel = [sub2, sub3]
    .filter(Boolean)
    .map((id) => GENRES.find((g) => String(g.id) === id)?.code)
    .join("・");

  /** 1ジャンを変えたら、同じジャンルのサブジャンルを外す (サーバーに弾かれるのに画面では矛盾が見えないため) */
  function selectMain(value: string) {
    setMainGenreId(value);
    if (sub2 === value) setSub2("");
    if (sub3 === value) setSub3("");
  }

  async function prepare(): Promise<string | null> {
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          generation: Number(generation),
          mainGenreId: Number(mainGenreId),
          displayName,
          subgenre2Id: sub2 ? Number(sub2) : null,
          subgenre3Id: sub3 ? Number(sub3) : null,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        return body?.error ?? "登録に失敗しました。";
      }
      // 端末に保存するパスキーの名前は、サーバーが決めたユーザーID (v1.68)
      const created = (await res.json().catch(() => null)) as { username?: string } | null;
      setName(created?.username ?? username);
      return null;
    } catch {
      return "通信に失敗しました。電波状況を確認してください。";
    }
  }

  if (phase !== "idle") return <PasskeyCreating phase={phase} error={error} onRetry={() => void retry()} />;

  const row = "flex min-h-[48px] items-center gap-3 px-4 text-[17px]";
  const ready = Boolean(username) && browser === "supported";

  return (
    <div className="space-y-6 pb-44">
      <header className="flex flex-col items-center gap-3 text-center">
        <Image src={iconImage} alt="" width={72} height={72} priority className="rounded-[18px] shadow-[0_6px_18px_rgba(0,0,0,0.18)]" />
        <h1 className="text-[28px] font-bold leading-tight">Final Flash に参加</h1>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success-bg)] px-3 py-1 text-[13px] font-semibold text-[var(--success-fg)]">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
            <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
          </svg>
          招待URL ・ {until}まで
        </span>
      </header>

      <section>
        <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-[20px] bg-[var(--cell)] [&>*]:ml-4 [&>*]:pl-0 [&>*:first-child]:ml-0 [&>*:first-child]:pl-4">
          <label className={row}>
            <span className="shrink-0">名前</span>
            <input
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              maxLength={20}
              placeholder="たろう"
              autoComplete="given-name"
              className="min-w-0 flex-1 bg-transparent text-right outline-none placeholder:text-[var(--muted)]"
            />
          </label>
          <PickerRow label="期" value={otherGeneration ? "other" : generation} onChange={(value) => {
            if (value === "other") {
              setOtherGeneration(true);
              setGeneration("");
            } else {
              setOtherGeneration(false);
              setGeneration(value);
            }
          }}>
            {generationChoices.map((g) => (
              <option key={g} value={String(g)}>
                {g}期
              </option>
            ))}
            <option value="other">ほかの期</option>
          </PickerRow>
          {otherGeneration ? (
            <label className={row}>
              <span className="shrink-0">期の数字</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={99}
                value={generation}
                onChange={(event) => setGeneration(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-right outline-none"
              />
            </label>
          ) : null}
          <PickerRow label="1ジャン" value={mainGenreId} onChange={selectMain}>
            <option value="">選ぶ</option>
            {GENRES.map((genre) => (
              <option key={genre.id} value={String(genre.id)}>
                {genre.code}
              </option>
            ))}
          </PickerRow>
          <button type="button" onClick={() => setSubOpen(true)} className={`${row} w-full text-left`}>
            <span className="flex-1">2ジャン・3ジャン</span>
            <span className="text-[var(--muted)]">{subLabel || "なし"}</span>
            <UpDown />
          </button>
        </div>
        <p className="px-4 pt-2 text-[13px] text-[var(--muted)]">
          {username ? `表示名は「${username}」になります。` : "1ジャンは登録したあと自分では変えられません。"}
        </p>
      </section>

      {username ? (
        <div className="flex items-center gap-3 rounded-[20px] bg-[var(--cell)] px-4 py-3">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--tint-soft)] text-[17px] font-semibold text-[var(--tint)]" aria-hidden>
            {Array.from(name)[0]}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[17px] font-semibold">{username}</span>
            <span className="block text-[13px] text-[var(--muted)]">メンバー</span>
          </span>
        </div>
      ) : null}

      <div className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[var(--background)] via-[var(--background)] to-transparent px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-6">
        <div className="mx-auto max-w-sm space-y-3">
          <PasskeyBrowserNotice />
          <ErrorMessage>{error}</ErrorMessage>
          <p className="text-center text-[13px] text-[var(--muted)]">パスワードは要りません。顔認証か指紋で入れます。</p>
          <button type="button" disabled={!ready} onClick={() => void start(prepare)} className={`${pillButtonClass} gap-2.5`}>
            <PasskeyGlyph />
            パスキーを作って登録
          </button>
        </div>
      </div>

      {subOpen ? (
        <Sheet title="2ジャン・3ジャン" onClose={() => setSubOpen(false)}>
          <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-[14px] bg-[var(--cell)]">
            <PickerRow label="2ジャン" value={sub2} onChange={setSub2}>
              <option value="">なし</option>
              {GENRES.filter((g) => String(g.id) !== mainGenreId && String(g.id) !== sub3).map((genre) => (
                <option key={genre.id} value={String(genre.id)}>
                  {genre.code}
                </option>
              ))}
            </PickerRow>
            <PickerRow label="3ジャン" value={sub3} onChange={setSub3}>
              <option value="">なし</option>
              {GENRES.filter((g) => String(g.id) !== mainGenreId && String(g.id) !== sub2).map((genre) => (
                <option key={genre.id} value={String(genre.id)}>
                  {genre.code}
                </option>
              ))}
            </PickerRow>
          </div>
          <p className="px-1 pt-2 text-[13px] text-[var(--muted)]">あとから設定で変えられます。</p>
        </Sheet>
      ) : null}
    </div>
  );
}

/** 右に今の値と ⌃⌄ を出し、押すと端末の選択肢が開く行 (iOS のポップアップボタン) */
function PickerRow({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="relative flex min-h-[48px] items-center gap-3 px-4 text-[17px]">
      <span className="flex-1">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="appearance-none bg-transparent pr-5 text-right text-[var(--muted)] outline-none [text-align-last:right]"
      >
        {children}
      </select>
      <span className="pointer-events-none absolute right-4">
        <UpDown />
      </span>
    </label>
  );
}

function UpDown() {
  return (
    <svg viewBox="0 0 12 18" width="9" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--muted)]" aria-hidden>
      <path d="m2.5 6.5 3.5-3.5 3.5 3.5M2.5 11.5 6 15l3.5-3.5" />
    </svg>
  );
}
