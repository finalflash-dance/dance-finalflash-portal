/**
 * 線で描いた小さな絵 (SPEC.md §12 / v1.65)。
 * 文字の記号 (✕ ⚠ ⚡ など) は端末で形や色が変わるので、同じ太さの線の絵にそろえる。
 * 色は親の文字色 (currentColor) をそのまま使う
 */
type Props = { size?: number; className?: string };

function Svg({ size = 16, className, children }: Props & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {children}
    </svg>
  );
}

export function CloseGlyph(props: Props) {
  return <Svg {...props}><path d="M6 6l12 12M18 6L6 18" /></Svg>;
}

export function WarningGlyph(props: Props) {
  return (
    <Svg {...props}>
      <path d="M12 3.5L2.5 20h19L12 3.5z" />
      <path d="M12 10v4.5M12 17.2v.01" />
    </Svg>
  );
}

/** 重なり (2つの輪が重なる) */
export function OverlapGlyph(props: Props) {
  return (
    <Svg {...props}>
      <circle cx="9" cy="12" r="5.5" />
      <circle cx="15" cy="12" r="5.5" />
    </Svg>
  );
}

/** 偏り (天秤) */
export function BalanceGlyph(props: Props) {
  return (
    <Svg {...props}>
      <path d="M12 4v16M7 20h10M5 7h14" />
      <path d="M5 7l-2.5 6a2.5 2.5 0 0 0 5 0L5 7zM19 7l-2.5 6a2.5 2.5 0 0 0 5 0L19 7z" />
    </Svg>
  );
}
