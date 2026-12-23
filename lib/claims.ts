/**
 * 空き申請 (claims) の時間帯計算 (SPEC.md §6.1)
 *
 * 「空きコマを申請済みと空きに分割する」計算は、タブ①のグリッド描画と
 * 申請シートの選択肢生成の**両方**で必要になる。両者がズレると
 * 「選べたのに申請すると弾かれる」という最悪の挙動になるため、
 * ここに純粋関数として集約して共用する。
 *
 * すべて 'HH:MM' 文字列のまま扱い Date を経由しない (lib/time.ts と同じ方針)。
 */

import { GENRE_BY_ID, type GenreCode } from "@/lib/constants";
import {
  CLAIM_STEP_MINUTES,
  fromMinutes,
  isOnStep,
  normalizeTime,
  splitRange,
  toMinutes,
} from "@/lib/time";
import type { ClaimUsageType, DateString, TimeString } from "@/lib/types";

export interface ClaimInfo {
  id: string;
  userId: string;
  username: string;
  startTime: TimeString;
  endTime: TimeString;
  usageType?: ClaimUsageType;
  genreId?: number | null;
  genreCode?: GenreCode | string | null;
  numberId?: string | null;
  numberName?: string | null;
  /** 非参加ナンバーの空き申請ではナンバー名とメモを伏せる */
  numberMasked?: boolean;
  isMine?: boolean;
  isParticipant?: boolean;
  purpose: string | null;
}

export interface ClaimGenreOption {
  id: number;
  code: GenreCode;
}

export interface ClaimNumberOption {
  id: string;
  name: string;
}

export type ClaimTargetInput =
  | { usageType: "genre"; genreId: number | null; numberId?: null }
  | { usageType: "number"; genreId?: null; numberId: string | null }
  | { usageType: EventClaimType; genreId?: null; numberId?: null };

/** 申請シートで選べる用途 */
export type ClaimChoice = Exclude<ClaimUsageType, "legacy">;
export type EventClaimType = "battle" | "session";

/**
 * サークルの催しとしての用途 (SPEC §6.1)。申請・取り消しできるのは折衝・3役・オーガナイザー (§3.9)
 */
export const EVENT_CLAIM_LABELS: Record<EventClaimType, string> = {
  battle: "バトル",
  session: "セッション会",
};

export function isEventClaim(
  usageType: ClaimUsageType | null | undefined,
): usageType is EventClaimType {
  return usageType === "battle" || usageType === "session";
}

/** 空きコマの窓に並べる申請のボタン */
export function claimChoices(
  canClaimForEvent: boolean,
): { usageType: ClaimChoice; label: string }[] {
  return [
    { usageType: "genre", label: "ジャンル練を申請" },
    { usageType: "number", label: "ナンバー練を申請" },
    ...(canClaimForEvent
      ? ([
          { usageType: "battle", label: "バトルを申請" },
          { usageType: "session", label: "セッション会を申請" },
        ] as const)
      : []),
  ];
}

/** 窓の見出し。旧データの申請は用途が分からないので、表示名だけ */
export function claimTitle(claim: Parameters<typeof claimDisplayLabel>[0]): string {
  const label = claimDisplayLabel(claim);
  return claim.usageType && claim.usageType !== "legacy" ? `${label}(空き申請)` : label;
}

export interface TimeRange {
  startTime: TimeString;
  endTime: TimeString;
}

/** 空きコマを分割した1区間。申請済みなら claim が入る */
export type OpenSegment =
  | ({ kind: "claimed"; claim: ClaimInfo } & TimeRange)
  | ({ kind: "free" } & TimeRange);

/**
 * 空きコマ (slots.status='open') を「申請済み」「空き」の区間に分割する。
 * SPEC §6.1「枠内をさらに分割表示: 申請済の時間帯は申請者username入りブロック、
 * 残りは『空き』ブロック」
 *
 * claims 同士は DB の排他制約で重ならないことが保証されているので、
 * ここでは重なりを考慮しない。
 *
 * 区間の切り出し自体は lib/time.ts の splitRange() が持つ。
 * 「予約枠 → コマ + 未割当」(SPEC §6.2 Step2-4) がまったく同じ計算なので、
 * 端点の扱いを2箇所で持たないようにしている。
 */
export function splitOpenSlot(
  slot: TimeRange,
  claims: ClaimInfo[],
): OpenSegment[] {
  return splitRange(slot, claims).map((segment) =>
    segment.kind === "filled"
      ? {
          kind: "claimed" as const,
          claim: segment.item,
          startTime: segment.startTime,
          endTime: segment.endTime,
        }
      : {
          kind: "free" as const,
          startTime: segment.startTime,
          endTime: segment.endTime,
        },
  );
}

/** 申請可能な範囲だけを取り出す (申請シートの選択肢の元) */
export function freeRanges(slot: TimeRange, claims: ClaimInfo[]): TimeRange[] {
  return splitOpenSlot(slot, claims)
    .filter((s) => s.kind === "free")
    // 刻み1つぶんも取れない区間は申請できないので落とす
    .filter(
      (s) => toMinutes(s.endTime) - toMinutes(s.startTime) >= CLAIM_STEP_MINUTES,
    )
    .map(({ startTime, endTime }) => ({ startTime, endTime }));
}

/**
 * これ以下の長さの空きは「空き」として画面に並べない (SPEC §6.1 / v1.91)。
 * 練習の合間の10分や枠の端の20分は、空いていても練習に使えない
 */
export const SHORT_FREE_MINUTES = 30;

/**
 * 空きとして画面に並べる長さがあるか。並べるかどうかだけの基準で、申請の決まりは変えない
 * (申請シートの選択肢は freeRanges() のまま)。
 */
export function isListedFree(range: TimeRange): boolean {
  return toMinutes(range.endTime) - toMinutes(range.startTime) > SHORT_FREE_MINUTES;
}

/** いまの日付と時刻 (日本時間)。空きのうち、過ぎた時間を落とすのに使う */
export interface Clock {
  today: DateString;
  now: TimeString;
}

/**
 * 空きのうち、これから使える時間 (SPEC §6.1-3)。
 * 今日は「今」を刻みに切り上げた時刻から。刻み1つぶんも残っていなければ null。
 */
export function remainingRange(
  range: TimeRange,
  date: DateString,
  { today, now }: Clock,
): TimeRange | null {
  if (date !== today) return range;
  const start = Math.max(
    toMinutes(range.startTime),
    Math.ceil(toMinutes(now) / CLAIM_STEP_MINUTES) * CLAIM_STEP_MINUTES,
  );
  if (toMinutes(range.endTime) - start < CLAIM_STEP_MINUTES) return null;
  return { startTime: fromMinutes(start), endTime: range.endTime };
}

/**
 * 選んだ開始時刻が、もう過ぎているか。シートを開いたまま時間がたったときに、送る直前で確かめる。
 * 今の時刻を含む刻み (15:34 なら 15:30) までは通す。確認の窓を読むあいだに弾かれないように。
 */
export function isPastStart(startTime: TimeString, date: DateString, { today, now }: Clock): boolean {
  return (
    date === today &&
    toMinutes(startTime) < Math.floor(toMinutes(now) / CLAIM_STEP_MINUTES) * CLAIM_STEP_MINUTES
  );
}

/**
 * 範囲内の刻み時刻を列挙する (SPEC §6.1: 10分刻みのプルダウン)。
 * 端点を含むので、開始用にも終了用にもそのまま使える。
 */
export function stepOptions(
  range: TimeRange,
  step: number = CLAIM_STEP_MINUTES,
): TimeString[] {
  const start = Math.ceil(toMinutes(range.startTime) / step) * step;
  const end = Math.floor(toMinutes(range.endTime) / step) * step;
  const options: TimeString[] = [];
  for (let m = start; m <= end; m += step) options.push(fromMinutes(m));
  return options;
}

export type ClaimValidation = { ok: true } | { ok: false; message: string };

/**
 * 申請内容の時間帯検証 (SPEC §6.1-2「クライアントで即時検証」)
 *
 * DB 側にも同じ制約がある (RLS ins_claims / claims_room_time_no_overlap / claims_ten_minutes CHECK)。
 * ここは**その手前で分かりやすい日本語を出すため**のもので、
 * 認可の最終防衛線ではない (SPEC §13.2)。
 *
 * `claims` には対象空きコマの申請だけでなく、同日・同部屋の他コマの申請を含めて渡すことで
 * 部屋×日×時間帯の重なりを申請前に弾ける。
 */
export function validateClaim(
  slot: TimeRange,
  claims: ClaimInfo[],
  startTime: string,
  endTime: string,
): ClaimValidation {
  const start = toMinutes(startTime);
  const end = toMinutes(endTime);

  if (end <= start) {
    return { ok: false, message: "終了時刻は開始時刻より後にしてください。" };
  }
  if (!isOnStep(startTime) || !isOnStep(endTime)) {
    return {
      ok: false,
      message: `時刻は${CLAIM_STEP_MINUTES}分刻みで選んでください。`,
    };
  }
  if (start < toMinutes(slot.startTime) || end > toMinutes(slot.endTime)) {
    return {
      ok: false,
      message: `この空きコマ(${normalizeTime(slot.startTime)}〜${normalizeTime(slot.endTime)})の範囲内で選んでください。`,
    };
  }
  const conflict = claims.find(
    (c) => start < toMinutes(c.endTime) && toMinutes(c.startTime) < end,
  );
  if (conflict) {
    return {
      ok: false,
      message: `${normalizeTime(conflict.startTime)}〜${normalizeTime(conflict.endTime)} は ${conflict.username} が申請済みです。`,
    };
  }
  return { ok: true };
}

/**
 * 用途(自分の1・2・3ジャン / 参加中ナンバー)の事前検証。
 * DB 側でも RLS (has_genre_now / is_number_member) で同じ制限を強制する。
 */
export function validateClaimTarget(
  target: ClaimTargetInput,
  myGenres: readonly ClaimGenreOption[],
  myNumbers: readonly ClaimNumberOption[],
): ClaimValidation {
  if (isEventClaim(target.usageType)) return { ok: true };
  if (target.usageType === "genre") {
    if (target.genreId === null) {
      return { ok: false, message: "ジャンルを選んでください。" };
    }
    const allowed = myGenres.some((g) => g.id === target.genreId);
    if (!allowed) {
      return {
        ok: false,
        message: "自分が所属している1・2・3ジャンから選んでください。",
      };
    }
    return { ok: true };
  }

  if (myNumbers.length === 0) {
    return {
      ok: false,
      message: "参加中のナンバーがありません。",
    };
  }
  if (!target.numberId) {
    return { ok: false, message: "ナンバーを選んでください。" };
  }
  const joined = myNumbers.some((n) => n.id === target.numberId);
  if (!joined) {
    return {
      ok: false,
      message: "参加中のナンバーから選んでください。",
    };
  }
  return { ok: true };
}

/**
 * 画面に表示する申請ラベル。
 * 非参加者のナンバー練はナンバー名を出さず「ナンバー練」に伏せる。
 */
export function claimDisplayLabel(
  claim: Pick<
    ClaimInfo,
    | "usageType"
    | "genreId"
    | "genreCode"
    | "numberName"
    | "numberMasked"
    | "purpose"
  >,
): string {
  if (claim.usageType === "genre") {
    const code =
      claim.genreCode ??
      (claim.genreId != null ? GENRE_BY_ID.get(claim.genreId)?.code : null);
    return code ? `${code}練` : "ジャンル練";
  }
  if (claim.usageType === "number") {
    if (claim.numberMasked) return "ナンバー練";
    return claim.numberName?.trim() || "ナンバー練";
  }
  if (isEventClaim(claim.usageType)) return EVENT_CLAIM_LABELS[claim.usageType];
  return claim.purpose?.trim() || "空き申請";
}

/** 非参加者にはナンバー練のメモも見せない */
export function claimVisibleNote(
  claim: Pick<ClaimInfo, "usageType" | "numberMasked" | "purpose">,
): string | null {
  if (claim.usageType === "number" && claim.numberMasked) return null;
  return claim.purpose?.trim() || null;
}
