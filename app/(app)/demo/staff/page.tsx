import { StaffHub } from "@/components/StaffHub";
import { demoRound } from "@/lib/scheduling/round";
import { demoRows } from "@/lib/supabase/demo-data";
import { parseDate } from "@/lib/time";

/** 運営のまとめのデモ (v1.67)。見本の回と名簿で開く */
export default function DemoStaff() {
  const round = demoRound();
  return (
    <StaffHub
      round={{ month: parseDate(round.month).month, stage: "希望を集めています", done: 1 }}
      isAdmin
      showEvents
      memberCount={demoRows("profiles").length}
      inviteLabel="受付中"
    />
  );
}
