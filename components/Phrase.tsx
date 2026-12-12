import { loadDefaultJapaneseParser } from "budoux";
import { Fragment } from "react";

/**
 * 日本語を文節の切れ目でだけ折り返す (SPEC §12「UI v4」/ v1.65)
 *
 * BudouX で文節に分け、間に `<wbr>` を入れて `word-break: keep-all` で包む。
 * iPhone のブラウザ (Chrome も含めて WebKit) は CSS の `word-break: auto-phrase`
 * が効かないので、こちらで切れ目を渡す。画面幅が変わっても「3役」の途中や
 * 「パス|キー」で切れない
 */
const parser = loadDefaultJapaneseParser();

export function phrases(text: string): string[] {
  return parser.parse(text);
}

export function Phrase({ children, className }: { children: string; className?: string }) {
  const parts = phrases(children);
  return (
    <span className={`phrase ${className ?? ""}`}>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? <wbr /> : null}
          {part}
        </Fragment>
      ))}
    </span>
  );
}
