import { AdminClient, type AdminUser } from "../../admin/AdminClient";
import { GENRES } from "@/lib/constants";
import { demoRows } from "@/lib/supabase/demo-data";
import { addDays, todayInTokyo } from "@/lib/time";

/** 管理者画面のデモ (SPEC §14.1 / v1.31.13)。見本の名簿で開く。保存はされない */
export default function DemoAdmin() {
  const users: AdminUser[] = demoRows("profiles").map((row) => ({
    userId: row.user_id as string,
    username: row.username as string,
    generation: row.generation as number,
    mainGenreId: row.main_genre_id as number,
    displayName: row.display_name as string,
    role: row.role as AdminUser["role"],
  }));
  const today = todayInTokyo();
  const lead = users.find((user) => user.role === "member" && user.mainGenreId === 1);
  return (
    <AdminClient
      currentUserId={users[0]?.userId ?? ""}
      initialUsers={users}
      initialGenreLeads={
        lead ? [{ genreId: 1, userId: lead.userId, username: lead.username }] : []
      }
      initialShowcaseEvents={[
        {
          id: "demo-event",
          kind: "farewell",
          performanceDate: addDays(today, 60),
          createdOn: today,
          genres: GENRES.map((genre) => ({
            genreId: genre.id,
            skipped: genre.code === "KRUMP",
            choreographers:
              genre.id === 1 && lead ? [{ userId: lead.userId, username: lead.username }] : [],
          })),
        },
      ]}
      loadError={null}
    />
  );
}
