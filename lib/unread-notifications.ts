/**
 * この端末で読んだお知らせ (SPEC.md §6.7.13)
 *
 * ベルの未読の数はレイアウトがサーバーで数える。レイアウトは画面を移っても
 * 描き直されないので、読んでホームへ戻っても数が減らなかった。読んだことを
 * ここに覚えてベルへ伝え、その場で減らす。
 *
 * id で覚えるのは、戻るで前の一覧が出てきて同じお知らせをもう一度押しても
 * 二重に減らさないため。
 */
const readAtById = new Map<string, string>();
const listeners = new Set<(change: number) => void>();

function emit(change: number) {
  for (const listener of listeners) listener(change);
}

/** 読んだ。まだ覚えていなければ、未読の数を1つ減らすよう伝える */
export function markReadHere(id: string, readAt: string): void {
  if (readAtById.has(id)) return;
  readAtById.set(id, readAt);
  emit(-1);
}

/** 保存に失敗したので未読に戻す */
export function undoReadHere(id: string): void {
  if (readAtById.delete(id)) emit(1);
}

/** この端末で読んだ時刻。読んでいなければ null */
export function readHereAt(id: string): string | null {
  return readAtById.get(id) ?? null;
}

/** 未読の数の増減を受け取る。返り値を呼ぶと止まる */
export function onUnreadChange(listener: (change: number) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
