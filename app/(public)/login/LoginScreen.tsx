"use client";

import Image from "next/image";
import { useState } from "react";

import { PasskeyAction } from "@/components/PasskeyAction";
import { Sheet } from "@/components/Sheet";
import { ErrorMessage } from "@/components/ui";
import heroImage from "@/assets/icon-source.jpg";

import { LoginForm } from "./LoginForm";

const lightPill =
  "flex h-[52px] w-full items-center justify-center rounded-full bg-white px-5 text-[17px] font-semibold text-black transition-opacity active:opacity-70 disabled:opacity-50";
const darkPill =
  "flex h-[52px] w-full items-center justify-center rounded-full border border-white/15 bg-white/[0.14] px-5 text-[17px] font-semibold text-white backdrop-blur-xl transition-opacity active:opacity-70";

export function LoginScreen({
  initialUsername,
  error,
  nextPath,
}: {
  initialUsername: string;
  error: string | null;
  /** ログインのあとに開く画面 (ふだんはホーム。ナンバーの招待リンクから来たらそこ。v1.95) */
  nextPath: string;
}) {
  const [sheet, setSheet] = useState<"password" | "help" | null>(initialUsername ? "password" : null);

  return (
    <div className="fixed inset-0 z-0 flex flex-col overflow-y-auto bg-black text-white">
      <h1 className="sr-only">Final Flash にログイン</h1>
      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        <Image
          src={heroImage}
          alt=""
          priority
          sizes="(max-width: 640px) 150vw, 820px"
          className="h-auto w-[150%] max-w-none sm:w-[820px]"
          style={{
            // 原画の外側(下の小さな文字を含む)は黒へ溶かす。Figma A1 の形
            maskImage: "radial-gradient(closest-side, #000 45%, transparent 74%)",
            WebkitMaskImage: "radial-gradient(closest-side, #000 45%, transparent 74%)",
          }}
        />
      </div>
      <div className="mx-auto w-full max-w-sm space-y-3 px-5 pb-[calc(env(safe-area-inset-bottom)+20px)]">
        <ErrorMessage>{error}</ErrorMessage>
        <PasskeyAction
          mode="signin"
          buttonClassName={lightPill}
          onSuccess={() => window.location.replace(nextPath)}
        />
        <button type="button" onClick={() => setSheet("password")} className={darkPill}>
          パスワードでログイン
        </button>
        <button
          type="button"
          onClick={() => setSheet("help")}
          className="mx-auto block px-3 py-2 text-[15px] text-white/60 active:opacity-70"
        >
          ログインできないとき
        </button>
      </div>

      {sheet === "password" ? (
        <Sheet title="パスワードでログイン" onClose={() => setSheet(null)}>
          <div className="text-[var(--foreground)]">
            <LoginForm initialUsername={initialUsername} nextPath={nextPath} />
          </div>
        </Sheet>
      ) : sheet === "help" ? (
        <Sheet title="ログインできないとき" onClose={() => setSheet(null)}>
          <div className="space-y-3 text-[15px] text-[var(--foreground)]">
            <p>パスキーをなくしたときは、3役にパスキーの再登録リンクをもらってください。リンクを開くと、この端末でパスキーを作り直せます。</p>
            <p>まだ登録していない人は、サークルで共有されている招待URLから登録してください。</p>
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}
