import Image from "next/image";

import logoImage from "@/assets/splash-logo.webp";

/**
 * ログイン・新規登録の上に置くロゴ (SPEC §12「UI v4」/ v1.65)
 *
 * 起動画面と同じ本物のロゴ (assets/splash-logo.webp) を黒い丸に置き、
 * 後ろから原画の光線の色が差す輪を付ける (後光)。輪はゆっくり回る。
 * 「視差効果を減らす」の人には回さない (globals.css の .brand-rays)
 */
export function BrandMark({ size = 128 }: { size?: number }) {
  const halo = Math.round(size * 1.9);
  return (
    <div
      className="relative mx-auto grid place-items-center"
      style={{ width: halo, height: halo }}
      aria-hidden
    >
      <span className="brand-rays absolute inset-0 rounded-full" />
      <span
        className="relative grid place-items-center rounded-full bg-black shadow-[0_10px_30px_rgba(0,0,0,0.28)]"
        style={{ width: size, height: size }}
      >
        <Image
          src={logoImage}
          alt=""
          priority
          unoptimized
          className="h-[88%] w-[88%]"
        />
      </span>
    </div>
  );
}
