/**
 * 鍵の報告に使う大きな丸いボタン (SPEC.md §6.1.1 / §6.1.2 / v1.80)
 *
 * 練習場所の開け閉めの窓と、部室の鍵の画面で同じ形を使う。
 * 地は文字色 (まだ)、報告が済んだ状態 (開いている・自分が持っている) は緑。
 * 絵は画面の地の色で描く (v1.51.3)。ダークでは丸が明るくなり、白では見えない
 */
export function RoundReportButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  /** 読み上げ用の名前 */
  label: string;
  /** 緑にするか */
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      className={`grid h-32 w-32 place-items-center rounded-full text-[var(--background)] shadow-[0_10px_30px_-12px_rgba(0,0,0,0.45)] transition-[background-color,transform] duration-300 active:scale-95 ${
        active ? "bg-[var(--success-fg)]" : "bg-[var(--foreground)]"
      }`}
    >
      {children}
    </button>
  );
}
