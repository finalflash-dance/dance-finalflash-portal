"use client";

import { useEffect, useMemo, useState } from "react";

import { COORDINATOR_OVERVIEW_EVENT } from "@/components/BackButton";
import { RulesButton } from "@/components/RulesSheet";
import { useRoomById } from "@/lib/rooms";
import { useSchemaV2 } from "@/lib/schema-context";
import { buildAvailability } from "@/lib/scheduling/availability";
import type { ScheduleRound } from "@/lib/scheduling/round";
import type { PlanInput } from "@/lib/scheduling/types";
import { startOfMonth, todayInTokyo } from "@/lib/time";
import type { DateString } from "@/lib/types";

import { ImportStep } from "./ImportStep";
import { ReservationSheetsSection } from "./ReservationSheetsSection";
import { MonthNav } from "./MonthNav";
import { CoordinatorOverview, type OverviewTarget } from "./Overview";
import { PublishStep } from "./PublishStep";
import { AutoAllocate, RoundStep, isAccepting, useMonthPlan } from "./RoundPanel";
import { SlotStep } from "./SlotStep";
import { useMonthReservations } from "./useMonthReservations";

/**
 * 折衝の画面 (SPEC.md §6.2 / v1.47)
 *
 * 仕事の順に 1 予約を入れる → 2 希望を集める → 3 割り振る → 4 公開する (v1.80 で4つにそろえた)。
 * URL の ?step= は前の6つの名前 (recruit・tally・auto・review など) も読む。
 * **月は一番上で1つだけ選び、全部の手順で共有する。** 手順のボタンにはその月の状態と済んだ印を出す。
 *
 * **この画面だけは PC を前提に組む** (v1.28)。③の表は画面幅をそのまま使い、
 * ほかの手順は縦に読む画面なので幅を抑える。
 */
type Step = "import" | "round" | "allocate" | "publish";

/** 手順の画面の見出し (v1.67。Figma D3 は「割り振り」) */
const STEP_TITLES: Record<Step, string> = {
  import: "予約を入れる",
  round: "希望を集める",
  allocate: "割り振り",
  publish: "公開する",
};

type FlowId = "import" | "recruit" | "tally" | "auto" | "review" | "publish";

/** 開く手順 (v1.53)。②③は日程調整の画面、④⑤は割り振りの画面を開く */
interface FlowStep {
  id: FlowId;
  view: Step;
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
  // 最初は「◯月の練習」(Figma D2)。手順を開くと ?step= を履歴に積み、戻ると最初の画面へ (v1.67)
  const [overview, setOverview] = useState(true);
  // 日程調整の表は DB の 0028 から (v1.49)。済んでいない DB では手順から外す
  const schemaV2 = useSchemaV2();
  const roomById = useRoomById();
  const [month, setMonth] = useState<DateString>(() => startOfMonth(todayInTokyo()));
  const [autoOpen, setAutoOpen] = useState(false);
  const [slotRevision, setSlotRevision] = useState(0);
  const [, setFlowId] = useState<FlowId | null>(null);
  const [autoKey, setAutoKey] = useState(0);
  // CSV と一緒に予約表を入れたら、下の一覧を読み直す (v1.80)
  const [sheetsKey, setSheetsKey] = useState(0);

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
      setOverview(false);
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

  useEffect(() => {
    function backToOverview() {
      if (new URLSearchParams(window.location.search).has("step")) {
        window.history.replaceState(window.history.state, "", window.location.pathname);
      }
      setOverview(true);
      window.scrollTo({ top: 0 });
    }
    function onPop() {
      if (!new URLSearchParams(window.location.search).has("step")) backToOverview();
    }
    window.addEventListener("popstate", onPop);
    window.addEventListener(COORDINATOR_OVERVIEW_EVENT, backToOverview);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener(COORDINATOR_OVERVIEW_EVENT, backToOverview);
    };
  }, []);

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

  function goFlow(target: Pick<FlowStep, "id" | "view">) {
    if (overview) {
      window.history.pushState(window.history.state, "", `${window.location.pathname}?step=${target.id}`);
      setOverview(false);
      window.scrollTo({ top: 0 });
    }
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

  // 予約のある日と建物。コマの時間を建物ごとに決めるのに使う
  const reservationDays = useMemo(
    () =>
      reservations.reservations.flatMap((r) => {
        const section = roomById.get(r.roomId)?.section;
        return section ? [{ date: r.date, section }] : [];
      }),
    [reservations.reservations, roomById],
  );

  const wide = step === "allocate";

  if (overview) {
    const slots = reservations.reservations.flatMap((r) => r.slots);
    const genreSlots = slots.filter((s) => s.status === "genre").length;
    const drafts = slots.filter((s) => !s.published).length;
    const views: Record<OverviewTarget, Step> = {
      import: "import",
      recruit: "round",
      auto: "allocate",
      review: "allocate",
      publish: "publish",
    };
    return (
      <main className="mx-auto w-full max-w-[1600px] px-4 pb-4 pt-2">
        <CoordinatorOverview
          month={month}
          onMonthChange={setMonth}
          round={monthPlan.round}
          loading={monthPlan.loading || (reservations.loading && reservations.reservations.length === 0)}
          accepting={isAccepting(monthPlan.round)}
          showRound={schemaV2}
          reservationCount={reservations.reservations.length}
          genreSlots={genreSlots}
          drafts={drafts}
          reflected={slots.length > 0 && drafts === 0}
          onOpen={(target) => goFlow({ id: target, view: views[target] })}
        />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1600px] space-y-4 px-4 py-4">
      {step === "publish" ? (
        <h1 className="sr-only">折衝</h1>
      ) : (
        <h1 className="mx-auto max-w-3xl text-[34px] font-bold leading-tight">
          {STEP_TITLES[step]}
        </h1>
      )}
      {/* 手順の切り替えは最初の画面の「流れ」へ (v1.67)。ここには月と決まりだけ */}
      <div className={`mx-auto max-w-3xl space-y-3 ${step === "publish" ? "hidden" : ""}`}>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <MonthNav month={month} onChange={setMonth} />
          </div>
          <RulesButton />
        </div>
      </div>

      <div className={wide ? "" : "mx-auto max-w-3xl"} data-tour="coord-body">
        {step === "import" ? (
          <ImportStep
            onImported={(imported) => {
              setMonth(imported);
              void monthPlan.reload();
            }}
            onSheetsAdded={() => setSheetsKey((k) => k + 1)}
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
            nextLabel={schemaV2 ? "希望を集める" : "割り振る"}
          />
        ) : null}
        {/* 職員に見せる予約表の画像 (v1.70。§6.11)。予約を入れるのと同じ画面に置く */}
        {step === "import" ? <ReservationSheetsSection key={sheetsKey} month={month} /> : null}
        {step === "import" ? null : step === "round" ? (
          <RoundStep
            month={month}
            plan={monthPlan}
            demo={Boolean(demo)}
            days={reservationDays}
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
            answered={(monthPlan.round?.answeredCount ?? 0) > 0}
            onTimesSaved={() => void monthPlan.reload()}
            onPublish={() => goFlow({ id: "publish", view: "publish" })}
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
            availability={availability}
            audience={monthPlan.round?.memberCount ?? monthPlan.input?.members.length ?? null}
            onPublished={() => void reloadReservations()}
            onBack={() => goFlow({ id: "review", view: "allocate" })}
          />
        )}
      </div>
    </main>
  );
}
