import { redirect } from "next/navigation";

import { getCurrentProfile } from "@/lib/auth/session";

import { LoginScreen } from "./LoginScreen";

/**
 * ログイン (SPEC.md §3.3 / v1.67。Figma A1)
 *
 * 黒い地に原画のロゴと光線を大きく置き、下に「パスキーでログイン」
 * 「パスワードでログイン」「ログインできないとき」。新規登録は招待URLから
 * (§3.2) なので、ここに入口は置かない。
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ username?: string; error?: string }>;
}) {
  if (await getCurrentProfile()) redirect("/");
  const { username, error } = await searchParams;
  return (
    <LoginScreen
      initialUsername={username ?? ""}
      error={error === "profile" ? "プロフィールが見つかりませんでした。3役に確認してください。" : null}
    />
  );
}
