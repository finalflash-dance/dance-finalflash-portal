"use client";

import { useState } from "react";

import { BalanceGlyph, OverlapGlyph } from "@/components/Glyphs";
import { Sheet } from "@/components/Sheet";

/**
 * 割り振りの決まり (SPEC.md §6.8.3 / v1.53)
 *
 * 折衝担当が「なぜこうなったか」を説明できるよう、決まり・点数・減点を絵で見せる。
 * 文章の正本は docs/scheduling-rules.md。
 */

export const COORDINATOR_FLOW = [
  { n: 1, label: "予約入力" },
  { n: 2, label: "希望募集" },
  { n: 3, label: "希望集計" },
  { n: 4, label: "自動割り振り" },
  { n: 5, label: "確認・手直し" },
  { n: 6, label: "予定へ反映" },
] as const;

const RULES: { icon: string; label: string; detail: string }[] = [
  { icon: "1", label: "1コマ1ジャンル", detail: "1つのコマに入るのは1ジャンルまで" },
  { icon: "≒", label: "コマ数はほぼ平等", detail: "どのジャンルも N か N+1 コマ" },
  { icon: "⇉", label: "同じ時間に2部屋は無し", detail: "同じジャンルを同じ時間に2部屋へ入れない" },
  { icon: "2", label: "1日2コマまで", detail: "同じジャンルは1日2コマまで" },
  { icon: "⟶", label: "2コマなら連続", detail: "同じ日の2コマは間が30分以内" },
  { icon: "◻︎", label: "広い部屋を月K回", detail: "どのジャンルも広い部屋に月K回(既定1回)" },
];

function Bar({ label, value, max, tone }: { label: string; value: number; max: number; tone: string }) {
  return (
    <div className="flex items-center gap-2 text-[13px]">
      <span className="w-14 shrink-0 text-[var(--muted)]">{label}</span>
      <span className="h-3 flex-1 overflow-hidden rounded-full bg-[var(--fill)]">
        <span className="block h-full rounded-full" style={{ width: `${(value / max) * 100}%`, backgroundColor: tone }} />
      </span>
      <span className="w-9 shrink-0 text-right font-semibold tabular-nums">×{value}</span>
    </div>
  );
}

export function RulesSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="割り振りの決まり" onClose={onClose} wide>
      <div className="space-y-5">
        <section aria-label="流れ">
          <ol className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {COORDINATOR_FLOW.map((step) => (
              <li key={step.n} className="rounded-xl bg-[var(--cell)] px-2 py-2 text-center">
                <span className="mx-auto grid h-6 w-6 place-items-center rounded-full bg-[var(--tint-solid)] text-[12px] font-bold text-white">
                  {step.n}
                </span>
                <span className="mt-1 block text-[12px] font-semibold leading-tight">{step.label}</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[13px] text-[var(--muted)]">
            ②は答えてもらうための公開、⑥は決まった練習をみんなのカレンダーに出すことです。
          </p>
        </section>

        <section aria-labelledby="rules-must" className="space-y-2">
          <h3 id="rules-must" className="text-[15px] font-semibold">必ず守る</h3>
          <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {RULES.map((rule) => (
              <li key={rule.label} className="flex items-start gap-2 rounded-xl bg-[var(--cell)] px-2.5 py-2" title={rule.detail}>
                <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--fill)] text-[14px] font-bold">
                  {rule.icon}
                </span>
                <span className="text-[13px] font-semibold leading-tight">
                  {rule.label}
                  <span className="sr-only">。{rule.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="rules-score" className="space-y-2">
          <h3 id="rules-score" className="text-[15px] font-semibold">点数(大きいほど入りやすい)</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 rounded-xl bg-[var(--cell)] p-3">
              <p className="text-[12px] font-semibold text-[var(--muted)]">回答</p>
              <Bar label="○" value={1} max={1.2} tone="var(--status-present-solid)" />
              <Bar label="△" value={0.5} max={1.2} tone="var(--status-partial-solid)" />
            </div>
            <div className="space-y-1.5 rounded-xl bg-[var(--cell)] p-3">
              <p className="text-[12px] font-semibold text-[var(--muted)]">ジャンル</p>
              <Bar label="1ジャン" value={1} max={1.2} tone="var(--tint-solid)" />
              <Bar label="2ジャン" value={0.7} max={1.2} tone="var(--tint-solid)" />
              <Bar label="3ジャン" value={0.5} max={1.2} tone="var(--tint-solid)" />
            </div>
            <div className="space-y-1.5 rounded-xl bg-[var(--cell)] p-3">
              <p className="text-[12px] font-semibold text-[var(--muted)]">部屋の広さ</p>
              <Bar label="狭い" value={0.8} max={1.2} tone="var(--muted)" />
              <Bar label="普通" value={1} max={1.2} tone="var(--muted)" />
              <Bar label="広い" value={1.2} max={1.2} tone="var(--muted)" />
            </div>
          </div>
          <p className="text-[13px] text-[var(--muted)]">同じ部屋で連続すると加点。</p>
        </section>

        <section aria-labelledby="rules-penalty" className="space-y-2">
          <h3 id="rules-penalty" className="text-[15px] font-semibold">減点(できるだけ避ける)</h3>
          <div className="grid gap-1.5 sm:grid-cols-2">
            <div className="flex items-center gap-2 rounded-xl bg-[var(--cell)] px-3 py-2 text-[13px]">
              <OverlapGlyph size={20} className="shrink-0 text-[var(--muted)]" />
              <span>
                <b>1ジャンと2・3ジャンの重なり</b>
                <span className="block text-[var(--muted)]">両方取る人は優先度の高いほうへ</span>
              </span>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-[var(--cell)] px-3 py-2 text-[13px]">
              <BalanceGlyph size={20} className="shrink-0 text-[var(--muted)]" />
              <span>
                <b>欠席の偏り</b>
                <span className="block text-[var(--muted)]">毎回出られない人を作らない</span>
              </span>
            </div>
          </div>
        </section>
      </div>
    </Sheet>
  );
}

/** 「? 割り振りの決まり」ボタン。押すと決まりの窓を開く */
export function RulesButton({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-[14px] font-semibold ${className}`}
      >
        <span aria-hidden className="grid h-5 w-5 place-items-center rounded-full bg-[var(--tint-solid)] text-[12px] text-white">?</span>
        割り振りの決まり
      </button>
      {open ? <RulesSheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}
