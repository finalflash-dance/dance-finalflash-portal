import { isValidApiKey } from "@/lib/api-key";
import { GENRES } from "@/lib/constants";
import { hasSupabaseEnv, sheetApiKey } from "@/lib/env";
import { loadGenreSchedule } from "@/lib/genre-schedule-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { daysBetween, isValidDateString } from "@/lib/time";

/**
 * GET /api/sheet/schedule?genre=BREAK&from=2027-01-01&to=2027-03-10  (SPEC.md §8.18 / v1.96)
 *
 * スプレッドシートが定期的に読む、練習日程と出欠。**読み取り専用**。
 * ログインの代わりに `Authorization: Bearer <SHEET_API_KEY>` を確かめる。
 * 鍵が無い・違うときは 404 を返し、APIがあること自体を教えない (§13.2)。
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 1回で読める日数の上限 (両端を入れて数える) */
const MAX_DAYS = 186;

const HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!hasSupabaseEnv() || !isValidApiKey(request, sheetApiKey())) {
    return new Response("Not Found", { status: 404, headers: HEADERS });
  }

  const params = new URL(request.url).searchParams;
  const genre = GENRES.find((g) => g.code === params.get("genre"));
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  if (!genre) return badRequest("genre が正しくありません");
  if (!isValidDateString(from) || !isValidDateString(to) || from > to) {
    return badRequest("from と to は 2027-01-01 の形で、from を先の日付にしてください");
  }
  if (daysBetween(from, to) + 1 > MAX_DAYS) {
    return badRequest(`期間は${MAX_DAYS}日までです`);
  }

  try {
    const practices = await loadGenreSchedule(createAdminClient(), genre, from, to);
    return Response.json(
      { generatedAt: new Date().toISOString(), genre: genre.code, from, to, practices },
      { headers: HEADERS },
    );
  } catch (error) {
    // 一部だけ返すと、読む側で「練習が消えた」に見える。全部やめて、次の回に任せる
    console.error("[sheet/schedule]", error);
    return Response.json(
      { error: "練習日程を読み出せませんでした" },
      { status: 503, headers: HEADERS },
    );
  }
}

function badRequest(error: string) {
  return Response.json({ error }, { status: 400, headers: HEADERS });
}
