/**
 * 役割を手で付ける (SPEC.md §3.4 / §14-4。v1.68)
 *
 *   実行: npm run set-role -- <ユーザーID> <admin|coordinator|member>
 *
 * v1.68 で合言葉による権限の追加をやめた。ふだんは3役が管理画面で役割を付けるが、
 * **最初の3役**だけは管理画面に入れる人がいないので、このスクリプトで付ける。
 *
 * 注意: service role key を使うため、このスクリプトは手元でのみ実行する。
 *       lib/supabase/admin.ts は "server-only" を含み Node 単体では動かないため、
 *       ここではクライアントを直接組み立てている。
 */

import { createClient } from "@supabase/supabase-js";

const ROLES = ["admin", "coordinator", "member"] as const;

async function main() {
  const [username, role] = process.argv.slice(2);
  if (!username || !ROLES.includes(role as (typeof ROLES)[number])) {
    console.error("使い方: npm run set-role -- <ユーザーID> <admin|coordinator|member>");
    process.exit(1);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    console.error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が必要です (.env.local に記入してから再実行)。");
    process.exit(1);
  }

  const supabase = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase
    .from("profiles")
    .update({ role })
    .eq("username", username)
    .select("username, role");
  if (error) throw error;
  if (!data?.length) {
    console.error(`ユーザーID「${username}」の人が見つかりません。`);
    process.exit(1);
  }
  console.log(`${data[0].username} の役割を ${data[0].role} にしました (接続先: ${new URL(url).host})。`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
