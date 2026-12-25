import Link from "next/link";

import { pillSecondaryButtonClass } from "@/components/ui";

/**
 * 使えない招待URL (SPEC.md §3.2 / v1.67。Figma A4)。
 * 招待URLなしで /signup を開いたときも同じ形で出す
 */
export function InviteInvalid({
  title = "この招待URLは使えません",
  message = "期限が切れたか、止められています。3役に新しいURLをもらってください。",
  action = { href: "/login", label: "ログイン画面へ" },
}: {
  title?: string;
  message?: string;
  /** 下のボタン。ナンバーの招待リンク (v1.95) はログイン済みで開くのでホームへ */
  action?: { href: string; label: string };
}) {
  return (
    <div className="fixed inset-0 flex flex-col bg-[var(--background)]">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center px-6 text-center">
        <span className="grid h-24 w-24 place-items-center rounded-full bg-[var(--fill)] text-[var(--muted)]" aria-hidden>
          <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
          </svg>
        </span>
        <h1 className="mt-6 text-[28px] font-bold leading-tight">{title}</h1>
        <p className="mt-3 text-[17px] text-[var(--muted)]">{message}</p>
      </div>
      <div className="mx-auto w-full max-w-sm px-5 pb-[calc(env(safe-area-inset-bottom)+20px)]">
        <Link href={action.href} className={pillSecondaryButtonClass}>
          {action.label}
        </Link>
      </div>
    </div>
  );
}
