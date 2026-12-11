import Link from "next/link";
import { redirect } from "next/navigation";

import { BrandMark } from "@/components/BrandMark";
import { PasskeyAction } from "@/components/PasskeyAction";
import { Phrase } from "@/components/Phrase";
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
      {/* 起動画面と同じ本物のロゴに後光 (v1.65 / UI v4) */}
      <div className="rise-in -mb-2">
        <BrandMark size={120} />
      </div>
      <h1 className="text-center text-[28px] font-bold leading-tight">ログイン</h1>
      <ErrorMessage>{error === "profile" ? "プロフィールが見つかりませんでした。新規登録済みの場合は3役に確認してください。" : null}</ErrorMessage>
      <PasskeyAction mode="signin" />
      <p className="text-center text-[14px] text-[var(--muted)]">
        <Phrase>パスキーが使えないときは3役に再登録リンクを頼んでください。</Phrase>
      </p>
      <details open={username ? true : undefined} className="group space-y-4 rounded-2xl bg-[var(--cell)] p-4">
        <summary className="flex cursor-pointer list-none items-center justify-between text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
          パスワードでログイン
          <span aria-hidden className="text-[var(--muted)] transition-transform duration-300 group-open:rotate-90">›</span>
        </summary>
        <LoginForm initialUsername={username ?? ""} />
      </details>
      <p className="text-center text-[15px]">
        <Link href="/signup" className="font-semibold text-[var(--tint)]">新規登録</Link>
      </p>
    </div>
  );
}
