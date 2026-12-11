import { z } from "zod";

import { writeAuditLog } from "@/lib/admin";
import { dummyEmail } from "@/lib/auth/email";
import { getCurrentProfile } from "@/lib/auth/session";
import { buildUsernameFromGenreId } from "@/lib/auth/username";
import { hasSupabaseEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * PATCH /api/me/name  (SPEC.md §6.4.1 / §8.9 / v1.68)
 *
 * 本人が自分の名前 (display_name) を変える。設定の上の「自分」の枠から呼ぶ。
 * username は `{期}{1ジャンコード}{名前}` なので名前と一緒に作り直す。
 * 期と1ジャンは本人では変えられない (3役が管理画面で直す, §6.5.1)。
 *
 * username とダミーメールの列は本人の権限では書けない (§5.2) ので、
 * 本人であることを確かめてから service role で書く。やることは
 * 管理画面の PATCH /api/admin/users/[id] の名前の変更と同じ。
 */
export const runtime = "nodejs";

const schema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "名前を入力してください")
    .max(20, "名前は20文字以内で入力してください"),
});

export async function PATCH(request: Request) {
  if (!hasSupabaseEnv()) {
    return Response.json(
      { error: "サーバーの設定が未完了です(Supabase 未接続)。" },
      { status: 503 },
    );
  }
  const me = await getCurrentProfile();
  if (!me) {
    return Response.json({ error: "ログインしてください。" }, { status: 401 });
  }

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "入力内容が不正です" },
      { status: 400 },
    );
  }
  const displayName = parsed.data.displayName;
  const nextUsername = buildUsernameFromGenreId(
    me.generation,
    me.main_genre_id,
    displayName,
  );
  if (nextUsername === me.username) {
    return Response.json({ username: me.username, displayName });
  }

  const admin = createAdminClient();
  const { data: existing, error: existingError } = await admin
    .from("profiles")
    .select("user_id")
    .eq("username", nextUsername)
    .maybeSingle();
  if (existingError) {
    return Response.json(
      { error: `DBに接続できませんでした: ${existingError.message}` },
      { status: 503 },
    );
  }
  if (existing) {
    return Response.json(
      {
        error: `ユーザーID「${nextUsername}」は既に使われています。名前の表記を変えてください。`,
      },
      { status: 409 },
    );
  }

  const { error: updateError } = await admin
    .from("profiles")
    .update({ username: nextUsername, display_name: displayName })
    .eq("user_id", me.user_id);
  if (updateError) {
    const status = updateError.code === "23505" ? 409 : 500;
    return Response.json(
      {
        error:
          status === 409
            ? `ユーザーID「${nextUsername}」は既に使われています。名前の表記を変えてください。`
            : `更新に失敗しました: ${updateError.message}`,
      },
      { status },
    );
  }

  // ダミーメールも username に合わせる (§3.3)。失敗したら名前を元に戻す
  const { error: authError } = await admin.auth.admin.updateUserById(
    me.user_id,
    { email: dummyEmail(nextUsername), email_confirm: true },
  );
  if (authError) {
    await admin
      .from("profiles")
      .update({ username: me.username, display_name: me.display_name })
      .eq("user_id", me.user_id);
    return Response.json(
      {
        error: `名前を変えられませんでした(元の名前に戻しました): ${authError.message}`,
      },
      { status: 500 },
    );
  }

  const warning = await writeAuditLog(admin, {
    actorId: me.user_id,
    targetUserId: me.user_id,
    action: "update_profile",
    detail: {
      before: { username: me.username, display_name: me.display_name },
      after: { username: nextUsername, display_name: displayName },
    },
  });

  return Response.json({
    username: nextUsername,
    displayName,
    ...(warning ? { warning } : {}),
  });
}
