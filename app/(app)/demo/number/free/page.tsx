import { FreeSlotsClient } from "../../../numbers/[id]/free/FreeSlotsClient";
import { DEMO_USER_ID, demoCalendar } from "../../data";
import { addDays, addMonths, endOfMonth, nowTimeInTokyo } from "@/lib/time";

export default function DemoNumberFreeSlots() {
  const { today, blocksByDate } = demoCalendar(false);
  return (
    <FreeSlotsClient
      number={{ id: "num-1", name: "秋ナンバー" }}
      practices={[
        { id: "n1", date: today, startTime: "21:00", endTime: "23:00", place: "スタジオA" },
        { id: "n3", date: addDays(today, 9), startTime: "19:00", endTime: "21:00", place: "練習室2(フレスコ)" },
      ]}
      blocksByDate={blocksByDate}
      initialDate={today}
      today={today}
      now={nowTimeInTokyo()}
      rangeEnd={endOfMonth(addMonths(today, 2))}
      currentUserId={DEMO_USER_ID}
    />
  );
}
