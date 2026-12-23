/**
 * 公式練を空きに戻す手順 (SPEC.md §8.16 / v1.90)
 *
 * コマの更新と出欠の削除は別々の書き込みなので、途中でつまずいたときの扱いをここで決める。
 * DB への書き込みは呼ぶ側 (/api/slots/vacate) が渡す。
 */
export interface VacateSteps {
  /** 公式練のままのコマだけを空きにし、**実際に変わった**コマの id を返す */
  vacate: () => Promise<{ ids: string[]; error?: string }>;
  /** 空きにしたコマの出欠を消し、消した件数を返す */
  removeAttendances: () => Promise<{ count: number; error?: string }>;
  /** 空きにしたコマを公式練に戻す */
  restore: (ids: string[]) => Promise<{ error?: string }>;
}

export type VacateResult =
  /** 空きになった。attendanceError は、出欠を消せず、公式練にも戻せなかったとき */
  | { kind: "done"; removed: number; attendanceError?: string }
  /** 先にほかの人が空きにした・動かした */
  | { kind: "conflict" }
  /** 空きになっていない (元の公式練のまま) */
  | { kind: "failed"; error: string };

export async function vacatePractice(expected: number, steps: VacateSteps): Promise<VacateResult> {
  const vacated = await steps.vacate();
  if (vacated.error !== undefined) return { kind: "failed", error: vacated.error };

  // 0件ならほかの人が先に空きにしている。ここで止めないと、中止のお知らせが2回届く
  if (vacated.ids.length === 0) return { kind: "conflict" };
  // まとめた部屋の一部だけ変わったときは、半端に残さず元に戻す
  if (vacated.ids.length !== expected) {
    const restored = await steps.restore(vacated.ids);
    return restored.error === undefined
      ? { kind: "conflict" }
      : { kind: "failed", error: `一部の部屋だけ空きになりました: ${restored.error}` };
  }

  // 空きのコマに出欠は付かない。残すと集計や出欠表に幽霊の行が出る
  const removed = await steps.removeAttendances();
  if (removed.error === undefined) return { kind: "done", removed: removed.count };

  // 消せなければ公式練に戻し、もう一度押せるようにする
  const restored = await steps.restore(vacated.ids);
  return restored.error === undefined
    ? { kind: "failed", error: `出欠の記録を消せませんでした: ${removed.error}` }
    : { kind: "done", removed: 0, attendanceError: removed.error };
}
