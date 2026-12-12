import { z } from "zod";

import { dummyEmail } from "@/lib/auth/email";
import { issueSession } from "@/lib/auth/issue-session";
import { isAuthJsonRequest } from "@/lib/auth/json-request";
import { createMemberRecords, memberFieldsSchema, reserveUsername } from "@/lib/auth/register";
import { hasSupabaseEnv } from "@/lib/env";
import { isInviteToken, readInviteByToken } from "@/lib/invites";
import { clientIp, hitRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * POST /api/auth/signup  (SPEC.md §8.1 / §3.2 / v1.67)
 *
 * 招待URLから、パスワードなしで登録する。パスキーは画面がこのあと作る。
 *
 * 1) 招待URLのトークンが受付中で期限内か確かめる (違えば 403)
 * 2) username 組立 → 重複チェック (409)
 * 3) auth.admin.createUser (ダミーメール, email_confirm: true, パスワードなし)
 * 4) profiles / user_subgenres / calendar_tokens。失敗したら auth ユーザーを消して戻す
 * 5) 招待URLの登録人数を1つ増やす (同時に期限・停止をもう一度確かめる)
 * 6) セッションを発行する (パスワードを使わない。§3.7.1 と同じ方法)
 */
export const runtime = "nodejs";

const tokenSchema = z.object({ token: z.string().refine(isInviteToken, "招待URLが正しくありません") });
const INVITE_INVALID = "この招待URLは使えません。3役に新しいURLをもらってください。";

export async function POST(request: Request) {
  if (!isAuthJsonRequest(request)) {
    return Response.json({ error: "このリクエスト形式は使えません。" }, { status: 415 });
  }

  // 試行回数の制限は DB で数える (§13.2 / v1.31.4)。IP ごと 5回/分
  if (!(await hitRateLimit(`signup:ip:${clientIp(request)}`, 5, 60_000))) {
    return Response.json(
      { error: "試行回数が多すぎます。1分ほど待ってからやり直してください。" },
      { status: 429 },
    );
  }

  if (!hasSupabaseEnv()) {
    return Response.json({ error: "サーバーの設定が未完了です(Supabase 未接続)。" }, { status: 503 });
  }

  const body = await request.json().catch(() => null);
  const token = tokenSchema.safeParse(body);
  if (!token.success) return Response.json({ error: INVITE_INVALID }, { status: 403 });
  const fields = memberFieldsSchema.safeParse(body);
  if (!fields.success) {
    return Response.json({ error: fields.error.issues[0]?.message ?? "入力内容が正しくありません。" }, { status: 400 });
  }

  const admin = createAdminClient();

  // ---- 1. 招待URL ----
  const invite = await readInviteByToken(admin, token.data.token);
  if (invite.kind === "unavailable") {
    return Response.json({ error: "いまは登録できません。3役に連絡してください。" }, { status: 503 });
  }
  if (invite.kind === "invalid") return Response.json({ error: INVITE_INVALID }, { status: 403 });

  // ---- 2. username 組立と重複チェック ----
  const reserved = await reserveUsername(admin, fields.data);
  if (!reserved.ok) return Response.json({ error: reserved.error }, { status: reserved.status });
  const username = reserved.value;

  // ---- 3. auth ユーザー作成 (パスワードなし) ----
  const email = dummyEmail(username);
  const { data: created, error: createError } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (createError || !created.user) {
    return Response.json({ error: "登録に失敗しました。" }, { status: 500 });
  }

  // ---- 4. プロフィールなど。失敗したら auth ユーザーを消して戻す ----
  const records = await createMemberRecords(admin, created.user.id, username, fields.data);
  if (!records.ok) {
    await admin.auth.admin.deleteUser(created.user.id);
    return Response.json({ error: records.error }, { status: records.status });
  }

  // ---- 5. 登録人数。ここで期限切れ・停止に当たったら作ったものを消して戻す ----
  const used = await admin.rpc("use_signup_invite", { p_token: token.data.token });
  if (used.error || !used.data) {
    await admin.auth.admin.deleteUser(created.user.id);
    return Response.json({ error: INVITE_INVALID }, { status: 403 });
  }

  // ---- 6. セッション ----
  const sessionReady = await issueSession(admin, await createClient(), email, created.user.id).catch(() => false);
  if (!sessionReady) {
    return Response.json(
      { error: "登録しましたが、ログインできませんでした。3役にパスキーの再登録リンクをもらってください。" },
      { status: 503 },
    );
  }
  return Response.json({ username }, { status: 201 });
}
