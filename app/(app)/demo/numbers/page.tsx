import { NumberCalendarClient } from "../../number-cal/NumberCalendarClient";
import { DEMO_USER_ID } from "../data";
import { addDays, todayInTokyo } from "@/lib/time";

export default function DemoNumbers() {
  const today = todayInTokyo();
  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-3">
      <NumberCalendarClient
        currentUserId={DEMO_USER_ID}
        numbers={[
          {
            id: "num-1",
            name: "秋ナンバー",
            isOwner: true,
            isMember: true,
            ownerName: "22BREAKたろう",
            memberCount: 8,
            nextEvent: { date: today, startTime: "21:00" },
          },
          {
            id: "num-2",
            name: "縦イベ HIPHOP",
            isOwner: false,
            isMember: true,
            ownerName: "22HIPHOPけん",
            memberCount: 14,
            nextEvent: { date: addDays(today, 3), startTime: "19:00" },
          },
        ]}
        numbersError={null}
        studioGenres={[
          {
            id: 1,
            code: "BREAK",
            leads: [{ userId: DEMO_USER_ID, username: "22BREAKたろう" }],
            showcases: [
              {
                id: "sc1", genreId: 1, name: "追いコン BREAK", performanceDate: addDays(today, 60),
                choreographers: [
                  { userId: "demo-choreo", username: "23BREAKじろう" },
                  { userId: "demo-other", username: "23POPはなこ" },
                ],
              },
            ],
            practices: [
              {
                id: "s3", date: addDays(today, 3), startTime: "18:00", endTime: "20:00",
                place: "スタジオA", note: "振り入れ", targetGenerations: null,
                createdBy: "demo-other", createdByName: "23POPはなこ", showcaseId: "sc1",
              },
              {
                id: "s1", date: addDays(today, 5), startTime: "20:00", endTime: "22:00",
                place: "スタジオB", note: null, targetGenerations: null,
                createdBy: DEMO_USER_ID, createdByName: "22BREAKたろう",
              },
            ],
          },
          // 2ジャン (v1.33)。ジャンルショーケースの練習など
          {
            id: 3,
            code: "POP",
            leads: [],
            showcases: [
              {
                id: "sc2", genreId: 3, name: "追いコン POP", performanceDate: addDays(today, 60),
                choreographers: [],
              },
            ],
            practices: [
              {
                id: "s2", date: addDays(today, 9), startTime: "18:00", endTime: "20:00",
                place: "スタジオA", note: "ショーケースの通し", targetGenerations: null,
                createdBy: "demo-other", createdByName: "23POPはなこ", showcaseId: "sc2",
              },
            ],
          },
        ]}
        generations={[25, 24, 23, 22]}
        viewer={{ userId: DEMO_USER_ID, role: "member", leadGenreIds: [1] }}
      />
    </main>
  );
}
