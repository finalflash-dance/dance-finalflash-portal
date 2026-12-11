import Link from "next/link";

import { PasskeyAction } from "@/components/PasskeyAction";

export function PasskeyEnrollment() {
  return (
    <section className="space-y-4">
      <h2 className="text-[17px] font-semibold">パスキー登録</h2>
      <PasskeyAction mode="register" />
      <Link href="/" className="block min-h-11 text-center text-[15px] leading-[44px] text-[var(--tint)]">
        あとで登録する
      </Link>
    </section>
  );
}
