import Link from "next/link";
import { redirect } from "next/navigation";

import { PasskeyAction } from "@/components/PasskeyAction";
import { ErrorMessage } from "@/components/ui";
import { getCurrentProfile } from "@/lib/auth/session";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (await getCurrentProfile()) redirect("/");
  const { error } = await searchParams;

  return (
    <div className="space-y-6">
      <h1 className="text-[28px] font-bold leading-tight">ログイン</h1>
      <ErrorMessage>{error === "profile" ? "プロフィールが見つかりませんでした。新規登録済みの場合は3役に確認してください。" : null}</ErrorMessage>
      <PasskeyAction mode="signin" />
      <p className="text-[14px] text-[var(--muted)]">パスキーが使えないときは3役に再登録リンクを頼んでください。</p>
      <p className="text-center text-[15px]">
        <Link href="/signup" className="underline">新規登録</Link>
      </p>
    </div>
  );
}
