/**
 * 時間の重なるものを横に並べるための列割り (SPEC.md §6.2 / v1.65)。
 *
 * 重なりがつながっている一群ごとに、空いている一番左の列へ順に置く。
 * 一群の中では列の数をそろえ、幅を等分する (Apple のカレンダーと同じ見せ方)
 */
export interface Span {
  start: number;
  end: number;
}

export function packLanes<T extends Span>(items: readonly T[]): { item: T; lane: number; lanes: number }[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const result: { item: T; lane: number; lanes: number }[] = [];
  let group: { item: T; lane: number; lanes: number }[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -Infinity;

  const close = () => {
    for (const entry of group) entry.lanes = laneEnds.length;
    result.push(...group);
    group = [];
    laneEnds = [];
  };

  for (const item of sorted) {
    if (group.length > 0 && item.start >= groupEnd) close();
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }
    group.push({ item, lane, lanes: 0 });
    groupEnd = Math.max(group.length === 1 ? -Infinity : groupEnd, item.end);
  }
  if (group.length > 0) close();
  return result;
}
