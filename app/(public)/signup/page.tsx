import { PasskeyEnrollment } from "@/components/PasskeyEnrollment";
import { getCurrentProfile } from "@/lib/auth/session";
import { generationChoices } from "@/lib/auth/generations";

import { SignupForm } from "./SignupForm";

/**
 * サインアップ (SPEC.md §3.2)
 *
 * Supabase の一般サインアップは無効化してあるため、登録は必ず
 * POST /api/auth/signup を経由する (合言葉の検証を強制するため)。
 */
// 期の候補は部員が増えると変わるので、開くたびに作る (v1.36)
export const dynamic = "force-dynamic";

export default async function SignupPage() {
  const profile = await getCurrentProfile();
  const choices = profile ? [] : await generationChoices();
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[28px] font-bold leading-tight">新規登録</h1>
        {!profile ? (
          <p className="mt-1 text-[15px] text-[var(--muted)]">サークル生合言葉が必要です。</p>
        ) : null}
      </header>
      {profile ? <PasskeyEnrollment /> : <SignupForm generationChoices={choices} />}
    </div>
  );
}
