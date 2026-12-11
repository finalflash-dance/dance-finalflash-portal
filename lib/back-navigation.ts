/**
 * 戻るの行き先を「push で戻した」ときの印 (SPEC.md §6.7.13 / v1.68)。
 *
 * 戻るボタンには2種類ある。
 *   - 来た画面へ `router.back()` で戻る画面 (練習場所の使用記録・鍵・お知らせ・ナンバーの画面など)
 *   - 決まった画面・覚えておいた画面へ `push` で移る画面 (運営のまとめ・設定・運営の中の画面)
 *
 * 後者が前者の画面へ push で「戻す」と、その画面の `router.back()` は push した側の画面へ
 * 戻ってしまい、行ったり来たりが止まらなくなる(使用記録 → 運営のまとめ → 戻る → 使用記録 …)。
 * そこで、push で戻したときは印を付け、着いた画面の戻るは `router.back()` を使わずに
 * その画面の決まった戻り先へ移る。
 *
 * レイアウトは画面の移動で作り直されないので、モジュールに持てば移動をまたいで残る。
 */
let pendingReturn: string | null = null;
let arrivedByReturn = false;

function pathOnly(href: string): string {
  return href.split(/[?#]/)[0] ?? href;
}

/** 戻るとして push する直前に呼ぶ */
export function markReturnNavigation(href: string) {
  pendingReturn = pathOnly(href);
}

/** 画面が変わったときに1回だけ呼ぶ (BackButton の effect) */
export function noteArrival(pathname: string) {
  arrivedByReturn = isReturnArrival(pendingReturn, pathname);
  pendingReturn = null;
}

/** 今の画面に、戻るとして push で着いたか */
export function cameByReturn(): boolean {
  return arrivedByReturn;
}

/** push で戻した先に着いたか (テスト用に純粋関数で持つ) */
export function isReturnArrival(pending: string | null, pathname: string): boolean {
  return pending !== null && pathOnly(pending) === pathname;
}

/** 下のタブの画面。ここへ移ったら、どこから来ても「入る前の画面」として覚えてよい */
export function isTabPath(pathname: string): boolean {
  const bare = pathname.replace(/^\/demo(?=\/|$)/, "") || "/";
  return bare === "/" || bare === "/number-cal";
}
