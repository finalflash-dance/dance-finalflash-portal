"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { ReservationSheetButton } from "@/components/ReservationSheetButton";
import { TimeWheel } from "@/components/TimeWheel";
import { toDrawables, type DayBlock } from "@/components/DayGrid";
import {
  ErrorMessage,
  Segmented,
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@/components/ui";
import {
  EVENT_CLAIM_LABELS,
  freeRanges,
  isEventClaim,
  isPastStart,
  remainingRange,
  stepOptions,
  validateClaim,
  validateClaimTarget,
  type ClaimChoice,
  type ClaimGenreOption,
  type ClaimNumberOption,
  type Clock,
  type TimeRange,
} from "@/lib/claims";
import {
  GENRE_BY_ID,
  GENRE_COLORS,
} from "@/lib/constants";
import { dbErrorMessage } from "@/lib/error-message";
import { useCanClaimForEvent, useRole } from "@/lib/role";
import { useRoomById } from "@/lib/rooms";
import { isMissingRelation } from "@/lib/schema-errors";
import {
  canEditShowcasePractice,
  isChoreographer,
  loadGenreLeads,
  loadShowcases,
  type Showcase,
} from "@/lib/showcases";
import { createClient } from "@/lib/supabase/client";
import {
  CLAIM_STEP_MINUTES,
  DAY_END_TIME,
  DAY_START_TIME,
  formatDateLabel,
  formatTimeRange,
  fromMinutes,
  nowTimeInTokyo,
  toMinutes,
  todayInTokyo,
} from "@/lib/time";
import { eventBlockStyle } from "@/lib/event-style";
import { showToast } from "@/lib/toast";
import type { DateString } from "@/lib/types";

/**
 * 空き申請シート (SPEC.md §6.1「空き申請フロー」・v1.57更新)
 *
 * 1. 対象部屋の当日タイムバー(9〜22時)を描画。不可・公式練・申請済は塞がった表示
 * 2. 空き範囲内で開始/終了を10分刻みで選択(同日・同部屋の既存申請すべてと重複させない)
 * 3. 用途は「ジャンル練(自分の1・2・3ジャン)」か「ナンバー練(参加中ナンバー)」。
 *    折衝・3役・オーガナイザーには「バトル」「セッション会」も出す (§3.9)
 * 4. 確認画面: 申請場所 / 申請日時 / 用途 / メモ →「はい/いいえ」
 * 5. claims へ insert。排他制約違反(23P01)は必ず起こりうるので最新状態を取り直す
 */

/** PostgreSQL の排他制約違反。同時申請で必ず片方がこれになる */
const EXCLUSION_VIOLATION = "23P01";
/** CHECK 制約違反 */
const CHECK_VIOLATION = "23514";
/** RLS 権限エラー */
const INSUFFICIENT_PRIVILEGE = "42501";

const BAR_HEIGHT = 260;

function readClock(): Clock {
  return { today: todayInTokyo(), now: nowTimeInTokyo() };
}

/** 選べる時刻と、最初に選んでおく開始・終了 (先頭の刻み1つぶん) */
function initialTimes(range: TimeRange): { startTime: string; endTime: string } {
  const options = stepOptions(range);
  return {
    startTime: options[0] ?? range.startTime,
    endTime: options[1] ?? options[options.length - 1] ?? range.endTime,
  };
}

export function ClaimSheet({
  date,
  slot,
  initialRange,
  roomBlocks,
  currentUserId,
  myGenres,
  myNumbers,
  initialUsageType = "genre",
  numberOnly = false,
  onClose,
}: {
  date: DateString;
  /** 申請対象の空きコマ */
  slot: DayBlock;
  /** タップした空き区間 */
  initialRange: { startTime: string; endTime: string };
  /** 同じ部屋・同じ日の全 slot。タイムバーと部屋全体の重複検証に使う */
  roomBlocks: DayBlock[];
  /** 申請者。RLS ins_claims が auth.uid() との一致を要求する */
  currentUserId: string;
  /** 自分の 1・2・3ジャン。未指定時はシート内で取得する */
  myGenres?: ClaimGenreOption[];
  /** 参加中のナンバー一覧。未指定時はシート内で取得する */
  myNumbers?: ClaimNumberOption[];
  /** 空きコマの窓で押したボタン (ジャンル練・ナンバー練。v1.73) */
  initialUsageType?: ClaimChoice;
  /** ナンバーの空き時間から開いたとき。用途とナンバーは決まっているので選ばせない (§6.3) */
  numberOnly?: boolean;
  onClose: () => void;
}) {
  const roomById = useRoomById();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [purpose, setPurpose] = useState("");
  const canClaimForEvent = useCanClaimForEvent();
  const [usageType, setUsageType] = useState<ClaimChoice>(
    numberOnly ? "number" : initialUsageType,
  );

  const [fetchedGenres, setFetchedGenres] = useState<ClaimGenreOption[]>(
    () => myGenres ?? [],
  );
  const [fetchedNumbers, setFetchedNumbers] = useState<ClaimNumberOption[]>(
    () => myNumbers ?? [],
  );
  const [loadingTargets, setLoadingTargets] = useState(
    () => myGenres === undefined || myNumbers === undefined,
  );

  useEffect(() => {
    if (myGenres !== undefined && myNumbers !== undefined) {
      setFetchedGenres(myGenres);
      setFetchedNumbers(myNumbers);
      setLoadingTargets(false);
      return;
    }

    let cancelled = false;
    async function loadTargets() {
      const supabase = createClient();
      const [profileRes, subgenresRes, membershipsRes] = await Promise.all([
        myGenres === undefined
          ? supabase
              .from("profiles")
              .select("main_genre_id")
              .eq("user_id", currentUserId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        myGenres === undefined
          ? supabase
              .from("user_subgenres")
              .select("slot, genre_id")
              .eq("user_id", currentUserId)
              .order("slot")
          : Promise.resolve({ data: null }),
        myNumbers === undefined
          ? supabase
              .from("number_members")
              .select("number_id")
              .eq("user_id", currentUserId)
          : Promise.resolve({ data: null }),
      ]);

      if (myGenres === undefined) {
        const seen = new Set<number>();
        const list: ClaimGenreOption[] = [];
        const addGenre = (id: number | null | undefined) => {
          if (id == null || seen.has(id)) return;
          const def = GENRE_BY_ID.get(id);
          if (!def) return;
          seen.add(id);
          list.push({ id: def.id, code: def.code });
        };
        addGenre(
          (profileRes.data as { main_genre_id: number | null } | null)
            ?.main_genre_id,
        );
        for (const row of (subgenresRes.data ?? []) as {
          genre_id: number;
        }[]) {
          addGenre(row.genre_id);
        }
        if (!cancelled) setFetchedGenres(list);
      } else if (!cancelled) {
        setFetchedGenres(myGenres);
      }

      if (myNumbers === undefined) {
        const memberIds = Array.from(
          new Set(
            ((membershipsRes.data ?? []) as { number_id: string }[]).map(
              (m) => m.number_id,
            ),
          ),
        );
        if (memberIds.length === 0) {
          if (!cancelled) setFetchedNumbers([]);
        } else {
          const { data: nums } = await supabase
            .from("numbers")
            .select("id, name")
            .in("id", memberIds)
            .order("name");
          if (!cancelled) {
            setFetchedNumbers((nums ?? []) as ClaimNumberOption[]);
          }
        }
      } else if (!cancelled) {
        setFetchedNumbers(myNumbers);
      }

      if (!cancelled) setLoadingTargets(false);
    }

    void loadTargets();
    return () => {
      cancelled = true;
    };
  }, [currentUserId, myGenres, myNumbers]);

  // 自分が扱えるショーケースの枠 (SPEC §3.10 / v1.97)。0045 の無い DB・読めないときは出さない
  const role = useRole();
  const [showcases, setShowcases] = useState<Showcase[]>([]);
  /** コレオ・部門長として関わっているジャンル。自分のジャンルでなくても選べるようにする */
  const [involvedGenreIds, setInvolvedGenreIds] = useState<number[]>([]);
  const [selectedShowcaseId, setSelectedShowcaseId] = useState<string | null>(null);
  useEffect(() => {
    if (numberOnly) return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      // 本番より後の練習は枠に入れない
      const [loaded, leads] = await Promise.all([
        loadShowcases(supabase, date),
        loadGenreLeads(supabase),
      ]);
      if (cancelled) return;
      const viewer = {
        userId: currentUserId,
        role,
        leadGenreIds: (leads ?? [])
          .filter((lead) => lead.userId === currentUserId)
          .map((lead) => lead.genreId),
      };
      const editable = (loaded.showcases ?? []).filter((s) =>
        canEditShowcasePractice(viewer, s, todayInTokyo()),
      );
      setShowcases(editable);
      // 3役はどの枠も扱えるので、扱える枠の全部でなく、自分が関わっているものだけにする
      setInvolvedGenreIds(
        editable
          .filter((s) => isChoreographer(s, currentUserId) || viewer.leadGenreIds.includes(s.genreId))
          .map((s) => s.genreId),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUserId, date, numberOnly, role]);

  const ownGenres = myGenres ?? fetchedGenres;
  // ほかのジャンルのコレオ・部門長なら、そのジャンルも選べるようにする (枠に入れる申請だけ)
  const resolvedGenres = useMemo(() => {
    const list = [...ownGenres];
    for (const id of involvedGenreIds) {
      const def = GENRE_BY_ID.get(id);
      if (def && !list.some((g) => g.id === def.id)) list.push({ id: def.id, code: def.code });
    }
    return list;
  }, [ownGenres, involvedGenreIds]);
  const resolvedNumbers = myNumbers ?? fetchedNumbers;

  const [selectedGenreId, setSelectedGenreId] = useState<number | null>(
    () => myGenres?.[0]?.id ?? null,
  );
  const [selectedNumberId, setSelectedNumberId] = useState<string | null>(
    () => myNumbers?.[0]?.id ?? null,
  );

  // 非同期取得完了後に最初の選択肢を自動で選ぶ
  useEffect(() => {
    if (
      resolvedGenres.length > 0 &&
      (selectedGenreId === null ||
        !resolvedGenres.some((g) => g.id === selectedGenreId))
    ) {
      setSelectedGenreId(resolvedGenres[0].id);
    }
  }, [resolvedGenres, selectedGenreId]);

  useEffect(() => {
    if (
      resolvedNumbers.length > 0 &&
      (selectedNumberId === null ||
        !resolvedNumbers.some((n) => n.id === selectedNumberId))
    ) {
      setSelectedNumberId(resolvedNumbers[0].id);
    }
  }, [resolvedNumbers, selectedNumberId]);

  // 同日・同部屋の全申請で重複チェックと空きレンジ抽出を行う
  const roomClaims = useMemo(
    () => roomBlocks.flatMap((block) => block.claims),
    [roomBlocks],
  );

  // タップした区間を含む空き範囲。ここから外は選ばせない
  const freeRange = useMemo(() => {
    const ranges = freeRanges(slot, roomClaims);
    return (
      ranges.find(
        (r) =>
          toMinutes(r.startTime) <= toMinutes(initialRange.startTime) &&
          toMinutes(initialRange.endTime) <= toMinutes(r.endTime),
      ) ??
      ranges[0] ?? { startTime: slot.startTime, endTime: slot.endTime }
    );
  }, [slot, roomClaims, initialRange]);

  // 今日の空きは、今より前を選ばせない (§6.1-3)。null ならもう終わっている
  const [clock, setClock] = useState(readClock);
  const remaining = useMemo(() => remainingRange(freeRange, date, clock), [freeRange, date, clock]);
  const range = remaining ?? freeRange;

  const options = useMemo(() => stepOptions(range), [range]);
  const [startTime, setStartTime] = useState(() => initialTimes(range).startTime);
  const [endTime, setEndTime] = useState(() => initialTimes(range).endTime);

  /**
   * 開始を変えたら終了も追従させる。
   * 終了のプルダウンは「開始より後」で絞り込むため、補正しないと
   * 選択肢に無い値が state に残り、表示と実態がズレる。
   */
  function changeStartTime(value: string) {
    setStartTime(value);
    if (toMinutes(endTime) <= toMinutes(value)) {
      const next = options.find((time) => toMinutes(time) > toMinutes(value));
      if (next) setEndTime(next);
    }
  }

  const room = roomById.get(slot.roomId);
  const timeValidation = remaining
    ? validateClaim(slot, roomClaims, startTime, endTime)
    : { ok: false as const, message: "この空きの時間は終わりました。" };
  const targetValidation = validateClaimTarget(
    usageType === "genre"
      ? { usageType, genreId: selectedGenreId }
      : usageType === "number"
        ? { usageType, numberId: selectedNumberId }
        : { usageType },
    resolvedGenres,
    resolvedNumbers,
  );
  const validation = !timeValidation.ok ? timeValidation : targetValidation;

  // 選んだジャンルの枠。ほかのジャンルでは「なし」を選べないので、先頭の枠にする
  const showcaseOptions =
    usageType === "genre" ? showcases.filter((s) => s.genreId === selectedGenreId) : [];
  const ownGenre = ownGenres.some((g) => g.id === selectedGenreId);
  const showcase =
    showcaseOptions.find((s) => s.id === selectedShowcaseId) ??
    (ownGenre ? null : (showcaseOptions[0] ?? null));

  const selectedGenre = resolvedGenres.find((g) => g.id === selectedGenreId);
  const selectedNumber = resolvedNumbers.find((n) => n.id === selectedNumberId);
  const targetLabel =
    usageType === "genre"
      ? `${selectedGenre?.code ?? "ジャンル"}練`
      : isEventClaim(usageType)
        ? EVENT_CLAIM_LABELS[usageType]
        : (selectedNumber?.name ?? "ナンバー練");

  async function submit() {
    if (!validation.ok) return;
    // 開いたまま時間がたっていたら、今から選び直してもらう
    const current = readClock();
    if (isPastStart(startTime, date, current)) {
      const rest = remainingRange(freeRange, date, current);
      const next = initialTimes(rest ?? freeRange);
      setClock(current);
      setStartTime(next.startTime);
      setEndTime(next.endTime);
      setConfirming(false);
      setError(rest ? "開始の時刻を過ぎたため、選び直しました。時刻を確かめてください。" : null);
      return;
    }
    setPending(true);
    setError(null);

    const supabase = createClient();
    const trimmedPurpose = purpose.trim() || null;

    let { error: insertError } = await supabase.from("claims").insert({
      slot_id: slot.id,
      // RLS の ins_claims が user_id = auth.uid() を要求するため、
      // 他人になりすました値を入れても DB で弾かれる
      user_id: currentUserId,
      date,
      room_id: slot.roomId,
      start_time: startTime,
      end_time: endTime,
      usage_type: usageType,
      genre_id: usageType === "genre" ? selectedGenreId : null,
      number_id: usageType === "number" ? selectedNumberId : null,
      purpose: trimmedPurpose,
      ...(showcase ? { showcase_id: showcase.id } : {}),
    });

    // マイグレーション 0034 未適用の環境でも動作させるフォールバック。
    // ナンバー名は平文メモに入れない (非参加者にも見える旧列のため)。
    if (insertError && isMissingRelation(insertError) && !isEventClaim(usageType) && !showcase) {
      const fallbackPurpose =
        usageType === "genre"
          ? trimmedPurpose
            ? `${selectedGenre?.code ?? ""}練: ${trimmedPurpose}`.slice(0, 40)
            : `${selectedGenre?.code ?? "ジャンル"}練`
          : "ナンバー練";

      const fallback = await supabase.from("claims").insert({
        slot_id: slot.id,
        user_id: currentUserId,
        start_time: startTime,
        end_time: endTime,
        purpose: fallbackPurpose,
      });
      insertError = fallback.error;
    }

    setPending(false);

    if (insertError) {
      if (insertError.code === EXCLUSION_VIOLATION) {
        // SPEC §6.1-5: 同時申請・同部屋の重複は DB で必ず片方が失敗する
        setError(
          "その時間帯は先に申請が入りました。最新の状態を読み込みます。",
        );
        router.refresh();
        return;
      }
      if (insertError.code === CHECK_VIOLATION) {
        setError(`時刻は${CLAIM_STEP_MINUTES}分刻みで選んでください。`);
        return;
      }
      if (insertError.code === INSUFFICIENT_PRIVILEGE) {
        setError(
          isEventClaim(usageType)
            ? "申請できませんでした。公開中の空き枠の中か、オーガナイザーの権限があるかを確かめてください。"
            : "所属しているジャンル・ナンバー、または公開中の空き枠の中で申請してください。",
        );
        return;
      }
      setError(dbErrorMessage("申請に失敗しました", insertError));
      return;
    }

    showToast("空き時間を申請しました");
    onClose();
    router.refresh();
  }

  return (
    <div
      data-no-swipe
      className="backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center"
    >
      <button
        type="button"
        aria-label="閉じる"
        className="absolute inset-0 h-full w-full cursor-default"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="空き時間の申請"
        className="sheet-in safe-bottom relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--background)] p-5 sm:rounded-2xl"
      >
        {confirming ? (
          <>
            <h3 className="text-lg font-bold">この内容で申請しますか?</h3>
            <dl className="mt-4 space-y-2 text-[15px]">
              <Row label="申請場所" value={room?.name ?? "-"} />
              <Row
                label="申請日時"
                value={`${formatDateLabel(date)} ${formatTimeRange(startTime, endTime)}`}
              />
              <Row label="用途" value={targetLabel} />
              {showcase ? <Row label="枠" value={showcase.name} /> : null}
              {purpose.trim() ? (
                <Row label="メモ" value={purpose.trim()} />
              ) : null}
            </dl>

            <ErrorMessage>{error}</ErrorMessage>

            <div className="mt-5 space-y-2">
              <button
                type="button"
                onClick={submit}
                disabled={pending}
                className={buttonClass}
              >
                {pending ? "申請中…" : "はい"}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={pending}
                className={secondaryButtonClass}
              >
                いいえ(戻る)
              </button>
            </div>
          </>
        ) : (
          <>
            <h3 className="text-lg font-bold">空き時間の申請</h3>
            <p className="mt-1 text-[15px] text-[var(--muted)]">
              {room?.name} / {formatDateLabel(date)}
            </p>
            {numberOnly && selectedNumber ? (
              <p className="mt-1 text-[15px] font-semibold">{selectedNumber.name}</p>
            ) : null}
            {/* 職員に見せる施設の予約表 (v1.70。§6.11) */}
            {room ? <ReservationSheetButton date={date} sections={[room.section]} /> : null}

            {numberOnly ? null : (
              <div className="mt-4">
                <Segmented
                  label="用途"
                  value={usageType}
                  onChange={(next) => {
                    setUsageType(next);
                    setError(null);
                  }}
                  options={[
                    { value: "genre", label: "ジャンル練" },
                    { value: "number", label: "ナンバー練" },
                    ...(canClaimForEvent
                      ? [
                          { value: "battle" as const, label: EVENT_CLAIM_LABELS.battle },
                          { value: "session" as const, label: EVENT_CLAIM_LABELS.session },
                        ]
                      : []),
                  ]}
                />
              </div>
            )}

            <div className="mt-4 flex gap-3">
              <TimeBar
                blocks={roomBlocks}
                available={range}
                selected={{ startTime, endTime }}
                selectedLabel={
                  isEventClaim(usageType)
                    ? EVENT_CLAIM_LABELS[usageType]
                    : usageType === "genre"
                      ? "ジャンル練"
                      : "ナンバー練"
                }
              />

              <div className="flex-1 space-y-3">
                <p className="text-[13px] text-[var(--muted)]">
                  選べる範囲: {formatTimeRange(range.startTime, range.endTime)}
                </p>

                {/* 開始・終了は指で回すダイヤル (v1.73。Haru「開始と終了の時刻選ぶの大変」) */}
                <div className="grid grid-cols-2 gap-2">
                  <TimeWheel
                    label="開始"
                    options={options.slice(0, -1)}
                    value={startTime}
                    onChange={changeStartTime}
                  />
                  <TimeWheel
                    label="終了"
                    options={options.filter((time) => toMinutes(time) > toMinutes(startTime))}
                    value={endTime}
                    onChange={setEndTime}
                  />
                </div>

                {numberOnly || isEventClaim(usageType) ? null : usageType === "genre" ? (
                  <div>
                    <span className="block text-[15px] font-medium">
                      対象ジャンル
                    </span>
                    {loadingTargets && resolvedGenres.length === 0 ? (
                      <p className="mt-1.5 text-[13px] text-[var(--muted)]">
                        読み込み中…
                      </p>
                    ) : resolvedGenres.length === 0 ? (
                      <p className="mt-1.5 text-[13px] text-[var(--muted)]">
                        所属ジャンルが未設定です
                      </p>
                    ) : (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {resolvedGenres.map((genre) => {
                          const selected = genre.id === selectedGenreId;
                          const color = GENRE_COLORS[genre.code];
                          return (
                            <button
                              key={genre.id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setSelectedGenreId(genre.id)}
                              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-[13px] font-bold transition-opacity ${
                                selected
                                  ? ""
                                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)]"
                              }`}
                              style={
                                selected
                                  ? {
                                      backgroundColor: color.bg,
                                      color: color.fg,
                                    }
                                  : undefined
                              }
                            >
                              {genre.code}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {showcaseOptions.length > 0 ? (
                      <div role="group" aria-label="ショーケース" className="mt-3">
                        <span className="block text-[15px] font-medium">ショーケース</span>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {[
                            ...(ownGenre ? [{ id: null, name: "なし" }] : []),
                            ...showcaseOptions.map((s) => ({ id: s.id as string | null, name: s.name })),
                          ].map((option) => {
                            const selected = (showcase?.id ?? null) === option.id;
                            return (
                              <button
                                key={option.id ?? "none"}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => setSelectedShowcaseId(option.id)}
                                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
                                  selected
                                    ? "bg-[var(--tint-solid)] text-white"
                                    : "border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)]"
                                }`}
                              >
                                {option.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div>
                    <span className="block text-[15px] font-medium">
                      対象ナンバー
                    </span>
                    {loadingTargets && resolvedNumbers.length === 0 ? (
                      <p className="mt-1.5 text-[13px] text-[var(--muted)]">
                        読み込み中…
                      </p>
                    ) : resolvedNumbers.length === 0 ? (
                      <div className="mt-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px]">
                        <p className="text-[var(--muted)]">
                          参加中のナンバーがありません
                        </p>
                        <Link
                          href="/number-cal"
                          onClick={onClose}
                          className="mt-1 inline-block font-medium text-[var(--tint)] underline underline-offset-2"
                        >
                          ナンバー一覧へ
                        </Link>
                      </div>
                    ) : resolvedNumbers.length <= 6 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {resolvedNumbers.map((num) => {
                          const selected = num.id === selectedNumberId;
                          return (
                            <button
                              key={num.id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setSelectedNumberId(num.id)}
                              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
                                selected
                                  ? "bg-[var(--tint-solid)] text-white"
                                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)]"
                              }`}
                            >
                              {num.name}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <select
                        aria-label="ナンバーを選ぶ"
                        className={inputClass}
                        value={selectedNumberId ?? ""}
                        onChange={(e) =>
                          setSelectedNumberId(e.target.value || null)
                        }
                      >
                        {resolvedNumbers.map((num) => (
                          <option key={num.id} value={num.id}>
                            {num.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <label className="block">
                  <span className="text-[15px] font-medium">
                    メモ
                    <span className="font-normal text-[var(--muted)]">
                      (任意)
                    </span>
                  </span>
                  <input
                    className={inputClass}
                    value={purpose}
                    onChange={(e) => setPurpose(e.target.value)}
                    maxLength={40}
                    placeholder={
                      isEventClaim(usageType)
                        ? "催しの名前など"
                        : usageType === "genre"
                          ? "基礎練など"
                          : "振付確認など"
                    }
                  />
                </label>
              </div>
            </div>

            {!loadingTargets && !validation.ok ? (
              <p className="mt-3 text-[15px] text-[var(--danger-fg)]">
                {validation.message}
              </p>
            ) : null}
            <ErrorMessage>{error}</ErrorMessage>

            <div className="mt-5 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setConfirming(true);
                }}
                disabled={loadingTargets || !validation.ok}
                className={buttonClass}
              >
                確認へ進む
              </button>
              <button
                type="button"
                onClick={onClose}
                className={secondaryButtonClass}
              >
                キャンセル
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-3">
      <dt className="w-20 shrink-0 text-[var(--muted)]">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

/**
 * 部屋のその日の帯 (SPEC §6.1-1)。
 * v1.73: 選べる範囲と選んでいる時間を重ね、ダイヤルと連動させる
 * (Haru「左のバーに使用可能時間と実際にどのくらい指定しているか連動して見れるように」)。
 * v1.73: 見た目をホームの部屋の表にそろえる (Haru「横の帯のUIが微妙だな。世界観は統一して」)。
 * 地はカード色、時刻は「18:00」、1時間ごとの細い線、コマは角丸でジャンルの色、空きはうすく。
 * 選んでいる開始〜終了は空きの上に濃い色のコマとして重ねる。
 * 縦の範囲は、その部屋のコマと選べる範囲が入るぶんだけ (1時間単位) にして、細くなりすぎないようにする。
 */
function TimeBar({
  blocks,
  available,
  selected,
  selectedLabel,
}: {
  blocks: DayBlock[];
  available: { startTime: string; endTime: string };
  selected: { startTime: string; endTime: string };
  selectedLabel: string;
}) {
  const starts = [...blocks.map((b) => toMinutes(b.startTime)), toMinutes(available.startTime)];
  const ends = [...blocks.map((b) => toMinutes(b.endTime)), toMinutes(available.endTime)];
  const dayStart = Math.max(toMinutes(DAY_START_TIME), Math.floor(Math.min(...starts) / 60) * 60);
  const dayEnd = Math.min(toMinutes(DAY_END_TIME), Math.ceil(Math.max(...ends) / 60) * 60);
  const span = Math.max(60, dayEnd - dayStart);
  const scale = BAR_HEIGHT / span;
  const top = (minutes: number) => (minutes - dayStart) * scale;

  // 時刻は1時間ごと。長い日 (6時間超) は2時間ごとにして詰まらないようにする
  const labelEvery = span > 6 * 60 ? 120 : 60;
  const hourMarks: number[] = [];
  for (let m = dayStart; m <= dayEnd; m += 60) hourMarks.push(m);

  const drawables = blocks.flatMap(toDrawables);
  const selStart = toMinutes(selected.startTime);
  const selEnd = toMinutes(selected.endTime);
  const selValid = selEnd > selStart;
  const selHeight = (selEnd - selStart) * scale;

  return (
    <div className="shrink-0 rounded-2xl bg-[var(--cell)] py-2 pr-1.5" aria-hidden>
      <div className="flex" style={{ height: BAR_HEIGHT }}>
        {/* 時間軸 (ホームの部屋の表と同じ「18:00」) */}
        <div className="relative w-9 shrink-0">
          {hourMarks
            .filter((m) => (m - dayStart) % labelEvery === 0)
            .map((m) => (
              <span
                key={m}
                className="absolute right-1 -translate-y-1/2 text-[11px] leading-none tabular-nums text-[var(--muted)]"
                style={{ top: top(m) }}
              >
                {fromMinutes(m)}
              </span>
            ))}
        </div>
        <div className="relative w-[68px]">
          {hourMarks.map((m) => (
            <div
              key={`line-${m}`}
              className="absolute inset-x-0 border-t border-[var(--separator)]"
              style={{ top: top(m) }}
            />
          ))}
          {drawables.map((drawable) => {
            const start = Math.max(toMinutes(drawable.startTime), dayStart);
            const end = Math.min(toMinutes(drawable.endTime), dayEnd);
            if (end <= start) return null;
            const height = (end - start) * scale;
            return (
              <div
                key={drawable.key}
                className="absolute inset-x-[2px] overflow-hidden rounded-[8px] px-1 py-0.5 text-[10px] font-bold leading-tight"
                style={{
                  top: top(start) + 1,
                  height: height - 2,
                  ...eventBlockStyle(drawable.color.bg, drawable.segment?.kind === "free"),
                }}
              >
                {height >= 18 ? <span className="block truncate">{drawable.label}</span> : null}
              </div>
            );
          })}
          {/* 選んでいる開始〜終了。ダイヤルを回すと一緒に動く */}
          {selValid ? (
            <div
              className="absolute inset-x-[2px] overflow-hidden rounded-[8px] bg-[var(--primary)] px-1 py-0.5 text-[10px] leading-tight text-[var(--primary-fg)] shadow-sm transition-[top,height] duration-150"
              style={{ top: top(selStart) + 1, height: Math.max(4, selHeight - 2) }}
            >
              {selHeight >= 18 ? (
                <span className="block truncate font-bold">{selectedLabel}</span>
              ) : null}
              {selHeight >= 44 ? (
                <span className="block tabular-nums opacity-90">
                  {selected.startTime}
                  <span className="block">〜{selected.endTime}</span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
