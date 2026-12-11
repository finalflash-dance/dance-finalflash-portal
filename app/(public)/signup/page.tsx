import { InviteInvalid } from "@/components/InviteInvalid";
import { PasskeyEnrollment } from "@/components/PasskeyEnrollment";
import { getCurrentProfile } from "@/lib/auth/session";

/**
 * 旧来の新規登録の入口 (SPEC.md §3.2)。v1.67 から登録は招待URL (/join/…) だけ。
 * ログイン済みでパスキーがまだの人には、ここでパスキーを登録できるようにしておく
 */
export const dynamic = "force-dynamic";

export default async function SignupPage() {
  const profile = await getCurrentProfile();
  if (profile) {
    return (
      <div className="space-y-6">
        <h1 className="text-center text-[28px] font-bold leading-tight">パスキーの登録</h1>
        <PasskeyEnrollment />
      </div>
    );
  }
  return (
    <InviteInvalid
      title="招待URLから登録してください"
      message="新しく登録するときは、3役が共有している招待URLを開いてください。"
    />
  );
}
