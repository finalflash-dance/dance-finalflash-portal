import Link from "next/link";
import { redirect } from "next/navigation";

import { PasskeyAction } from "@/components/PasskeyAction";
import { ErrorMessage } from "@/components/ui";
import { getCurrentProfile } from "@/lib/auth/session";

import { LoginForm } from "./LoginForm";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ username?: string; error?: string }>;
}) {
  if (await getCurrentProfile()) redirect("/");
  const { username, error } = await searchParams;

  return (
    <div className="space-y-6">
      <h1 className="text-[28px] font-bold leading-tight">ログイン</h1>
      <ErrorMessage>{error === "profile" ? "プロフィールが見つかりませんでした。新規登録済みの場合は3役に確認してください。" : null}</ErrorMessage>
      <PasskeyAction mode="signin" />
      <p className="text-[14px] text-[var(--muted)]">パスキーが使えないときは3役に再登録リンクを頼んでください。</p>
      <details open={username ? true : undefined} className="space-y-4 rounded-xl bg-[var(--surface)] p-3">
        <summary className="cursor-pointer text-[15px] font-semibold">パスワードでログイン</summary>
        <LoginForm initialUsername={username ?? ""} />
      </details>
      <p className="text-center text-[15px]">
        <Link href="/signup" className="underline">新規登録</Link>
      </p>
    </div>
  );
}
