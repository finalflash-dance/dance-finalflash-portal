import type { CSSProperties } from "react";

/**
 * 予定の見た目 (SPEC.md §12 / v1.50 → v1.50.2)
 *
 * 予定の色をそのまま塗ると、色の濃い板が並んで文字も読みにくい。
 * **地は予定の色を混ぜた色・文字は予定の色を濃くした色**にする。v1.65 から強い色の外周と左の帯を付ける (UI v4)。
 * ライト・ダークのどちらでも読めるよう、背景色・文字色と混ぜて作る (color-mix)。
 *
 * **割合は WCAG AA (4.5:1) を両テーマで満たす値にしてある** (v1.50.2)。ジャンル9色・ナンバー8色・
 * イベント・申請済みのすべてで、地 30% / 文字 35% はライト 5.07・ダーク 4.80 以上。
 * うすい予定 (他ジャンル・空き) は地を 14% にして見分ける。**透明度 (opacity) で薄めない** (文字まで薄くなるため)。
 * 割合を変えるときは、全部の色で計算し直すこと。
 *
 * 色は var(...) でもよい (空きコマの色はテーマで変わる)。
 */
const TINT = 30;
const PALE_TINT = 14;
const INK = 35;

/** 予定の色を混ぜた地 */
export function eventTint(color: string, pale = false): string {
  return `color-mix(in srgb, ${color} ${pale ? PALE_TINT : TINT}%, var(--cell))`;
}

/** 地の上の文字 (予定の色を文字色に寄せて、読める濃さにする) */
export function eventInk(color: string): string {
  return `color-mix(in srgb, ${color} ${INK}%, var(--foreground))`;
}

/**
 * 外周と左の帯 (v1.65 / UI v4)。予定の強い色で 1px の外周と 3px の左の帯を描く。
 * 隣り合う予定の境目と、どの色の予定かがひと目で分かる。うすい予定には付けない
 */
export function eventEdge(color: string, ring = 1, bar = 3): string {
  return `inset 0 0 0 ${ring}px ${color}, inset ${bar}px 0 0 ${color}`;
}

/** 地 + 文字 + 外周。時間表・部屋の表のブロックに使う */
export function eventBlockStyle(color: string, pale = false): CSSProperties {
  return {
    backgroundColor: eventTint(color, pale),
    color: eventInk(color),
    ...(pale ? {} : { boxShadow: eventEdge(color) }),
  };
}

/**
 * 割り振りのコマ (v1.65)。Haru「コンポーネントの外周をその色の強い色で囲う」。
 * 外周 1.5px と左 4px。下書きは外周を点線にして、公開済みと見分ける
 */
export function slotFaceStyle(color: string, published = true): CSSProperties {
  return {
    backgroundColor: eventTint(color),
    color: eventInk(color),
    boxShadow: published ? eventEdge(color, 1.5, 4) : `inset 4px 0 0 ${color}`,
    ...(published ? {} : { outline: `1.5px dashed ${color}`, outlineOffset: "-1.5px" }),
  };
}
