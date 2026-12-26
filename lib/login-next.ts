/**
 * ログインのあとに戻る画面 (SPEC.md §3.3 / v1.95)
 *
 * 戻してよいのは**ナンバーの招待リンクだけ**。`?next=` は誰でも書けるので、
 * 決まった形のもの以外は捨てる (外のサイトへ飛ばされるのを防ぐ)。
 */
const NUMBER_INVITE_PATH = /^\/number-invite\/[A-Za-z0-9_-]{22}$/;

export function safeNextPath(value: unknown): string | null {
  return typeof value === "string" && NUMBER_INVITE_PATH.test(value) ? value : null;
}

/** 未ログインで開いた画面から送る、ログイン画面のアドレス */
export function loginPath(from: string): string {
  const next = safeNextPath(from);
  return next ? `/login?next=${encodeURIComponent(next)}` : "/login";
}
