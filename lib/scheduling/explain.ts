import { ROOM_BY_ID } from "@/lib/constants";
import { formatDateLabel, toMinutes } from "@/lib/time";

import { effectiveMinBig, isBigRoom, keyOf } from "./plan";
import type { Candidate, PlanInput, PlanResult, PlanSettings } from "./types";

/**
 * 割り振り結果で「なぜこのジャンルか」をコマ単位で説明する (SPEC.md §6.8.4 / v1.54)。
 *
 * DB にも React にも触れない純粋な計算。結果の 1 マス分と 9 ジャンルすべての
 * 見込み人数・重なり・効いた制約を返す。
 */

const CONTIGUOUS_GAP_MINUTES = 30;

export interface GenreSlotComparison {
  genreId: number;
  code: string;
  isAssigned: boolean;
  /** このジャンルの 1ジャン部員数 */
  mainMembers: number;
  /** 重なりを引く前の ○ / △ */
  rawOk: number;
  rawMaybe: number;
  /** 優先度の高いジャンルへ流れる人を引いた後の ○ / △・1ジャン○ */
  ok: number;
  maybe: number;
  mainOk: number;
  lostToOverlap: number;
  /** 見込み人数 (○ + △ × maybeWeight) */
  expected: number;
  /** ジャンル順位と部屋の広さを掛けた点数 */
  weightedScore: number;
  /** この月に入っているコマ数 */
  monthSlots: number;
  /** この日の他のコマに入っている数 */
  daySlots: number;
  /** 広い部屋に入っている合計回数 */
  bigSlots: number;
  sameTimeElsewhere: boolean;
  sameRoomAdjacent: boolean;
  breaksContiguity: boolean;
  positives: string[];
  penalties: string[];
  blockers: string[];
}

export interface SlotExplanation {
  candidateId: string;
  date: string;
  startTime: string;
  endTime: string;
  roomId: number;
  roomName: string;
  roomWeight: number;
  isBigRoom: boolean;
  minBigRequired: number;
  perGenreTarget: number;
  assignedGenreId: number | null;
  assignedGenreCode: string | null;
  belowMin: boolean;
  genres: GenreSlotComparison[];
  summary: string;
}

function overlaps(a: Candidate, b: Candidate): boolean {
  return (
    a.date === b.date &&
    toMinutes(a.startTime) < toMinutes(b.endTime) &&
    toMinutes(b.startTime) < toMinutes(a.endTime)
  );
}

function breaksDayContiguity(
  dayCandidates: Candidate[],
  existingForGenre: Candidate[],
  target: Candidate,
): boolean {
  if (existingForGenre.length === 0) return false;
  const ranges = [...new Map(dayCandidates.map((c) => [`${c.startTime}-${c.endTime}`, c])).values()]
    .map((c) => ({ start: c.startTime, end: c.endTime }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const indexOfRange = (c: Candidate) =>
    ranges.findIndex((r) => r.start === c.startTime && r.end === c.endTime);

  const combined = [...existingForGenre, target];
  const indices = [...new Set(combined.map(indexOfRange))]
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);

  for (let i = 0; i + 1 < indices.length; i++) {
    if (indices[i + 1] - indices[i] !== 1) return true;
    const gap =
      toMinutes(ranges[indices[i + 1]].start) - toMinutes(ranges[indices[i]].end);
    if (gap > CONTIGUOUS_GAP_MINUTES) return true;
  }
  return false;
}

export function explainSlot(
  input: PlanInput,
  settings: PlanSettings,
  result: PlanResult,
  candidateId: string,
): SlotExplanation {
  const byId = new Map(input.candidates.map((c) => [c.id, c]));
  const candidate = byId.get(candidateId);
  if (!candidate) {
    throw new Error(`候補のコマ ${candidateId} が見つかりません`);
  }

  const assigned = result.assignments.find((a) => a.candidateId === candidateId) ?? null;
  const genreCodeById = new Map(input.genres.map((g) => [g.id, g.code]));
  const roomName = (ROOM_BY_ID.get(candidate.roomId)?.name ?? `部屋${candidate.roomId}`).replace(
    /[(（][^)）]*[)）]$/,
    "",
  );
  const roomWeight = settings.roomWeights[candidate.roomId] ?? 1;
  const bigRoom = isBigRoom(settings, candidate.roomId);
  const minBigRequired = effectiveMinBig(input, settings);
  const perGenreTarget = result.perGenreUsed ?? settings.perGenre;
  const key = keyOf(candidate);

  // このコマと同時刻に別の部屋へ入っているジャンル
  const concurrentGenres = new Set(
    result.assignments
      .filter((a) => a.candidateId !== candidateId && overlaps(byId.get(a.candidateId)!, candidate))
      .map((a) => a.genreId),
  );

  const dayCandidates = input.candidates.filter((c) => c.date === candidate.date);

  const comparisons: GenreSlotComparison[] = input.genres.map((genre) => {
    const isAssigned = assigned?.genreId === genre.id;
    const myAssignments = result.assignments.filter((a) => a.genreId === genre.id);
    const otherMyAssignments = myAssignments.filter((a) => a.candidateId !== candidateId);
    const otherSameDayCandidates = otherMyAssignments
      .map((a) => byId.get(a.candidateId)!)
      .filter((c) => c.date === candidate.date);

    const monthSlots = myAssignments.length;
    const daySlots = otherSameDayCandidates.length;
    const bigSlots = myAssignments.filter((a) =>
      isBigRoom(settings, byId.get(a.candidateId)!.roomId),
    ).length;

    const mainMembers = input.members.filter((m) => m.genres[0] === genre.id).length;

    let rawOk = 0;
    let rawMaybe = 0;
    let ok = 0;
    let maybe = 0;
    let mainOk = 0;
    let lostToOverlap = 0;
    let weightedRaw = 0;

    for (const member of input.members) {
      const rank = member.genres.indexOf(genre.id);
      if (rank === -1) continue;
      const answer = input.answers[member.id]?.[key];
      if (answer !== "ok" && answer !== "maybe") continue;
      if (answer === "ok") rawOk++;
      else rawMaybe++;

      const goesElsewhere = member.genres.slice(0, rank).some((g) => concurrentGenres.has(g));
      if (goesElsewhere) {
        lostToOverlap++;
        continue;
      }
      if (answer === "ok") {
        ok++;
        if (rank === 0) mainOk++;
      } else {
        maybe++;
      }
      const ansWeight = answer === "ok" ? 1 : settings.maybeWeight;
      weightedRaw += ansWeight * (settings.genreWeights[rank] ?? 0);
    }

    const expected = ok + maybe * settings.maybeWeight;
    const weightedScore = weightedRaw * roomWeight;

    const sameTimeElsewhere = concurrentGenres.has(genre.id);
    const sameRoomAdjacent = otherSameDayCandidates.some((other) => {
      if (other.roomId !== candidate.roomId) return false;
      const gapBefore = toMinutes(candidate.startTime) - toMinutes(other.endTime);
      const gapAfter = toMinutes(other.startTime) - toMinutes(candidate.endTime);
      return (
        (gapBefore >= 0 && gapBefore <= CONTIGUOUS_GAP_MINUTES) ||
        (gapAfter >= 0 && gapAfter <= CONTIGUOUS_GAP_MINUTES)
      );
    });
    const breaksContiguity =
      !isAssigned &&
      !sameTimeElsewhere &&
      breaksDayContiguity(dayCandidates, otherSameDayCandidates, candidate);

    const blockers: string[] = [];
    if (sameTimeElsewhere) blockers.push("同じ時間の別部屋にあり");
    if (!isAssigned && daySlots >= settings.maxPerDay) {
      blockers.push(`この日すでに${daySlots}コマ(上限${settings.maxPerDay})`);
    }
    if (breaksContiguity) blockers.push("同日の他コマと連続しない");
    if (!isAssigned && monthSlots >= perGenreTarget + 1) {
      blockers.push(`月${monthSlots}コマで上限`);
    }

    const penalties: string[] = [];
    if (lostToOverlap > 0) penalties.push(`重なり −${lostToOverlap}人`);

    const positives: string[] = [];
    if (sameRoomAdjacent && settings.sameRoomBonus > 0) positives.push("前後のコマと同じ部屋");
    if (isAssigned && bigRoom && minBigRequired > 0 && bigSlots <= minBigRequired) {
      positives.push(`広い部屋の確保(${bigSlots}回目)`);
    }
    if (isAssigned && roomWeight > 1) {
      positives.push(`広い部屋 ×${Number(roomWeight.toFixed(2))}`);
    }

    return {
      genreId: genre.id,
      code: genre.code,
      isAssigned,
      mainMembers,
      rawOk,
      rawMaybe,
      ok,
      maybe,
      mainOk,
      lostToOverlap,
      expected,
      weightedScore,
      monthSlots,
      daySlots,
      bigSlots,
      sameTimeElsewhere,
      sameRoomAdjacent,
      breaksContiguity,
      positives,
      penalties,
      blockers,
    };
  });

  // 割当済み → 制約に引っかからない候補 (点数の高い順) → 制約で入れない候補
  comparisons.sort((a, b) => {
    if (a.isAssigned !== b.isAssigned) return a.isAssigned ? -1 : 1;
    const aBlocked = a.blockers.length > 0;
    const bBlocked = b.blockers.length > 0;
    if (aBlocked !== bBlocked) return aBlocked ? 1 : -1;
    return b.weightedScore - a.weightedScore || b.expected - a.expected;
  });

  const assignedRow = comparisons.find((g) => g.isAssigned) ?? null;
  const assignedGenreCode = assigned ? (genreCodeById.get(assigned.genreId) ?? null) : null;
  const dateLabel = formatDateLabel(candidate.date);
  const timeRange = `${candidate.startTime}〜${candidate.endTime}`;

  const summary = buildSummary({
    dateLabel,
    timeRange,
    roomName,
    assignedRow,
    comparisons,
    perGenreTarget,
  });

  return {
    candidateId,
    date: candidate.date,
    startTime: candidate.startTime,
    endTime: candidate.endTime,
    roomId: candidate.roomId,
    roomName,
    roomWeight,
    isBigRoom: bigRoom,
    minBigRequired,
    perGenreTarget,
    assignedGenreId: assigned?.genreId ?? null,
    assignedGenreCode,
    belowMin: assigned?.belowMin ?? false,
    genres: comparisons,
    summary,
  };
}

function buildSummary({
  dateLabel,
  timeRange,
  roomName,
  assignedRow,
  comparisons,
  perGenreTarget,
}: {
  dateLabel: string;
  timeRange: string;
  roomName: string;
  assignedRow: GenreSlotComparison | null;
  comparisons: GenreSlotComparison[];
  perGenreTarget: number;
}): string {
  if (!assignedRow) {
    const blockedCount = comparisons.filter((g) => g.blockers.length > 0).length;
    if (blockedCount === comparisons.length) {
      return `${dateLabel} ${timeRange} ${roomName}は空きです。全ジャンルが月のコマ数上限(${perGenreTarget}〜${perGenreTarget + 1}コマ)または同時間帯・1日上限の決まりに当たるため入れていません。`;
    }
    return `${dateLabel} ${timeRange} ${roomName}は空きです。各ジャンルに${perGenreTarget}〜${perGenreTarget + 1}コマを均等に配った結果、残った時間帯のため空きとして開放されます。`;
  }

  const head = `${dateLabel} ${timeRange} ${roomName}は ${assignedRow.code} です(○${assignedRow.ok}人・△${assignedRow.maybe}人、1ジャン○${assignedRow.mainOk}人)。`;
  const reasons: string[] = [];
  const nextEligible = comparisons.find((g) => !g.isAssigned && g.blockers.length === 0);
  if (nextEligible && assignedRow.weightedScore >= nextEligible.weightedScore) {
    reasons.push(
      `次点の ${nextEligible.code}(○${nextEligible.ok}人・△${nextEligible.maybe}人)より見込み点が高い`,
    );
  } else if (nextEligible) {
    reasons.push(
      `他コマでの重なり・参加の偏り・月コマ数のバランスから全体点が高くなる`,
    );
  }
  if (assignedRow.positives.length > 0) {
    reasons.push(assignedRow.positives.join("・"));
  }

  const blockedHigher = comparisons.find(
    (g) => !g.isAssigned && g.blockers.length > 0 && g.rawOk > assignedRow.ok,
  );
  const tail = blockedHigher
    ? `なお、${blockedHigher.code}(○${blockedHigher.rawOk}人)は${blockedHigher.blockers[0]}のため対象外です。`
    : "";

  const middle = reasons.length > 0 ? `${reasons.join("、")}ためこのコマに入っています。` : "";
  return `${head}${middle}${tail}`;
}
