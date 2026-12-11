"use client";

import { useEffect, useMemo, useState } from "react";

import { RulesButton } from "@/components/RulesSheet";
import { useSchemaV2 } from "@/lib/schema-context";
import { buildAvailability } from "@/lib/scheduling/availability";
import type { ScheduleRound } from "@/lib/scheduling/round";
import type { PlanInput } from "@/lib/scheduling/types";
import { startOfMonth, todayInTokyo } from "@/lib/time";
import type { DateString } from "@/lib/types";

import { ImportStep } from "./ImportStep";
import { MonthNav } from "./MonthNav";
import { PublishStep } from "./PublishStep";
import { AutoAllocate, RoundStep, isAccepting, useMonthPlan } from "./RoundPanel";
import { SlotStep } from "./SlotStep";
import { useMonthReservations } from "./useMonthReservations";

/**
 * 折衝の画面 (SPEC.md §6.2 / v1.47)
 *
 * 仕事の順に ① 予約入力 → ② 希望募集 → ③ 希望集計 → ④ 自動割り振り → ⑤ 確認・手直し → ⑥ 予定へ反映 (v1.53)。
 * 画面は4つ (予約・日程調整・割り振り・公開) のまま、②③と④⑤は同じ画面を開く。
 * **月は一番上で1つだけ選び、全部の手順で共有する。** 手順のボタンにはその月の状態と済んだ印を出す。
 *
 * **この画面だけは PC を前提に組む** (v1.28)。③の表は画面幅をそのまま使い、
 * ほかの手順は縦に読む画面なので幅を抑える。
 */
type Step = "import" | "round" | "allocate" | "publish";

type FlowId = "import" | "recruit" | "tally" | "auto" | "review" | "publish";

/** 画面に出す6つの手順 (v1.53)。②③は日程調整の画面、④⑤は割り振りの画面を開く */
interface FlowStep {
  id: FlowId;
  view: Step;
  label: string;
  status: string;
  done: boolean;
}

/** URL の ?step= を手順と画面に直す (従来の slots・2・plan も読む) */
function parseStepParam(value: string | null): { step: Step; flowId: FlowId; autoOpen: boolean } | null {
  switch (value) {
    case "import":
      return { step: "import", flowId: "import", autoOpen: false };
    case "round":
    case "recruit":
      return { step: "round", flowId: "recruit", autoOpen: false };
    case "tally":
      return { step: "round", flowId: "tally", autoOpen: false };
    case "plan":
    case "auto":
      return { step: "allocate", flowId: "auto", autoOpen: true };
    case "slots":
    case "2":
    case "allocate":
    case "review":
      return { step: "allocate", flowId: "review", autoOpen: false };
    case "publish":
      return { step: "publish", flowId: "publish", autoOpen: false };
    default:
      return null;
  }
}

export interface CoordinatorPlan {
  round: ScheduleRound;
  input: PlanInput;
  me?: string;
  storageKey?: string;
}

export function CoordinatorClient({
  plan,
  openRoundMonth,
  isAdmin = false,
}: {
  /** 見本の割り振り (Supabase の無い環境だけ) */
  plan?: CoordinatorPlan;
  /** 3役か (公開済みの公式練の対象期を変えられる。v1.51) */
  isAdmin?: boolean;
  /** 受付中の日程調整の月 (?step=plan で来たときにその月を開く。v1.44) */
  openRoundMonth?: DateString | null;
}) {
  const [step, setStep] = useState<Step>("import");
  // 日程調整の表は DB の 0028 から (v1.49)。済んでいない DB では手順から外す
  const schemaV2 = useSchemaV2();
  const [month, setMonth] = useState<DateString>(() => startOfMonth(todayInTokyo()));
  const [autoOpen, setAutoOpen] = useState(false);
  const [slotRevision, setSlotRevision] = useState(0);
  const [flowId, setFlowId] = useState<FlowId | null>(null);
  const [autoKey, setAutoKey] = useState(0);

  // ?month=…&step=… で来たらその月・手順から (割り振りの案を下書きにしたあと等)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const target = params.get("month");
    const rawStep = params.get("step");
    if (target && /^\d{4}-\d{2}-01$/.test(target)) {
      setMonth(target as DateString);
    } else if ((rawStep === "plan" || rawStep === "auto") && (openRoundMonth ?? plan?.round.month)) {
      setMonth((openRoundMonth ?? plan?.round.month) as DateString);
    }
    const parsed = parseStepParam(rawStep);
    if (parsed) {
      if (parsed.step === "round" && !schemaV2) {
        setStep("allocate");
        setFlowId("auto");
        setAutoOpen(false);
      } else {
        setStep(parsed.step);
        setFlowId(parsed.flowId);
        setAutoOpen(parsed.autoOpen);
        if (parsed.step === "allocate") setAutoKey((k) => k + 1);
      }
    }
  }, [plan?.round.month, openRoundMonth, schemaV2]);

  // 見本の回答 (見ている人の回答は端末に保存している。v1.35)
  const [demoInput, setDemoInput] = useState(plan?.input);
  useEffect(() => {
    if (!plan?.storageKey || !plan.me) return;
    try {
      const raw = localStorage.getItem(plan.storageKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      setDemoInput((prev) => (prev ? { ...prev, answers: { ...prev.answers, [plan.me!]: saved } } : prev));
    } catch {}
  }, [plan?.storageKey, plan?.me]);
  const demo = useMemo(
    () => (plan && demoInput ? { round: plan.round, input: demoInput } : undefined),
    [plan, demoInput],
  );

  const monthPlan = useMonthPlan(month, demo);
  const reservations = useMonthReservations(month);
  const availability = useMemo(() => buildAvailability(monthPlan.input), [monthPlan.input]);

  // 手順を切り替えたら数を読み直す (③で置いたコマ・④で公開したものを手順のボタンに出す)
  const { reload: reloadReservations } = reservations;
  useEffect(() => {
    void reloadReservations();
  }, [step, slotRevision, reloadReservations]);

  const flow = useMemo(() => {
    const slots = reservations.reservations.flatMap((r) => r.slots);
    const genreSlots = slots.filter((s) => s.status === "genre").length;
    const drafts = slots.filter((s) => !s.published).length;
    const round = monthPlan.round;
    const accepting = isAccepting(round);
    const reflected = slots.length > 0 && drafts === 0;
    const all: FlowStep[] = [
      {
        id: "import",
        view: "import",
        label: "予約入力",
        status: reservations.reservations.length ? `${reservations.reservations.length}枠` : "なし",
        done: reservations.reservations.length > 0,
      },
      {
        id: "recruit",
        view: "round",
        label: "希望募集",
        status: round ? (accepting ? "受付中" : "締切済み") : "未公開",
        done: Boolean(round),
      },
      {
        id: "tally",
        view: "round",
        label: "希望集計",
        status: round ? `${round.answeredCount}/${round.memberCount}人` : "—",
        done: Boolean(round) && !accepting,
      },
      {
        id: "auto",
        view: "allocate",
        label: "自動割り振り",
        status: genreSlots ? `${genreSlots}コマ` : "—",
        done: genreSlots > 0,
      },
      {
        id: "review",
        view: "allocate",
        label: "確認・手直し",
        status: drafts ? `下書き ${drafts}` : genreSlots ? "済み" : "—",
        done: genreSlots > 0 && drafts === 0,
      },
      {
        id: "publish",
        view: "publish",
        label: "予定へ反映",
        status: reflected ? "反映済み" : drafts ? `${drafts}件待ち` : "—",
        done: reflected,
      },
    ];
    return schemaV2 ? all : all.filter((f) => f.view !== "round");
  }, [reservations.reservations, monthPlan.round, schemaV2]);

  // 今の手順: 押したもの。押していなければ、その画面の最初の手順
  const activeFlow = flowId && flow.find((f) => f.id === flowId)?.view === step
    ? flowId
    : (flow.find((f) => f.view === step)?.id ?? null);

  function goFlow(target: FlowStep) {
    setFlowId(target.id);
    setStep(target.view);
    if (target.id === "auto") {
      setAutoOpen(true);
      setAutoKey((k) => k + 1);
    } else if (target.id === "review") {
      setAutoOpen(false);
      setAutoKey((k) => k + 1);
    }
  }

  const wide = step === "allocate";

  return (
    <main className="mx-auto w-full max-w-[1600px] space-y-4 px-4 py-4">
      <h1 className="sr-only">折衝</h1>
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <MonthNav month={month} onChange={setMonth} />
          </div>
          <RulesButton />
        </div>
        <nav aria-label="折衝の手順" data-tour="coord-steps">
          <ol className={`grid gap-1.5 ${flow.length === 6 ? "grid-cols-3 sm:grid-cols-6" : "grid-cols-2 sm:grid-cols-4"}`}>
            {flow.map((f, index) => {
              const on = activeFlow === f.id;
              return (
                <li key={f.id} className="relative">
                  <button
                    type="button"
                    aria-current={on ? "step" : undefined}
                    onClick={() => goFlow(f)}
                    className={`w-full rounded-2xl px-2.5 py-2 text-left transition-[background-color,box-shadow] ${
                      on ? "bg-[var(--background)] shadow-[0_0_0_2px_var(--tint)]" : "bg-[var(--cell)] active:opacity-70"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-[14px] font-semibold leading-tight">
                      <span
                        aria-hidden
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                          f.done
                            ? "bg-[var(--status-present-solid)] text-white"
                            : on
                              ? "bg-[var(--tint-solid)] text-white"
                              : "bg-[var(--fill)] text-[var(--muted)]"
                        }`}
                      >
                        {f.done ? "✓" : index + 1}
                      </span>
                      <span className="truncate">{f.label}</span>
                      {f.done ? <span className="sr-only">(済み)</span> : null}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-[var(--muted)] tabular-nums">
                      {f.status}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>

      <div className={wide ? "" : "mx-auto max-w-3xl"} data-tour="coord-body">
        {step === "import" ? (
          <ImportStep
            onImported={(imported) => {
              setMonth(imported);
              void monthPlan.reload();
            }}
            onNext={() => {
              if (schemaV2) {
                setFlowId("recruit");
                setStep("round");
              } else {
                setFlowId("auto");
                setStep("allocate");
                setAutoOpen(true);
                setAutoKey((k) => k + 1);
              }
            }}
            nextLabel={schemaV2 ? "② 希望募集へ" : "④ 自動割り振りへ"}
          />
        ) : step === "round" ? (
          <RoundStep
            month={month}
            plan={monthPlan}
            demo={Boolean(demo)}
            onNext={() => {
              setFlowId("auto");
              setStep("allocate");
              setAutoOpen(true);
              setAutoKey((k) => k + 1);
            }}
            onImport={() => {
              setFlowId("import");
              setStep("import");
            }}
          />
        ) : step === "allocate" ? (
          <SlotStep
            key={`${month}-${slotRevision}`}
            month={month}
            availability={availability}
            header={
              <AutoAllocate
                key={`${month}-${autoKey}`}
                month={month}
                plan={monthPlan}
                initialOpen={autoOpen}
                onDrafted={() => {
                  setAutoOpen(false);
                  setFlowId("review");
                  setSlotRevision((r) => r + 1);
                  window.scrollTo({ top: 0 });
                }}
              />
            }
          />
        ) : (
          <PublishStep
            month={month}
            isAdmin={isAdmin}
            onPublished={() => void reloadReservations()}
          />
        )}
      </div>
    </main>
  );
}
