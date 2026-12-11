import type { MetadataRoute } from "next";

/**
 * Web App Manifest (SPEC.md §12 / v1.13.1)
 *
 * ホーム画面に追加したときの見た目を決める。
 *   - `name` / `short_name` … アイコンの下に出る名前
 *   - `display: standalone` … Safari の URL バーやタブを出さずに開く
 *   - `background_color`   … 起動直後のスプラッシュの地色
 *
 * **iOS のアイコン自体はこの manifest ではなく `app/apple-icon.png` が使われる。**
 * manifest 側の icons は Android や PC のブラウザ向け。両方置いておくこと。
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ff Calendar",
    short_name: "ff Calendar",
    description: "練習日程・空き申請・ナンバーの管理サイト",
    start_url: "/",
    display: "standalone",
    /*
     * **既定のテーマの地の色と揃える** (v1.39 でライトが既定に戻った)。
     *
     * iOS はこの色を起動時のスプラッシュだけでなく**画面上端
     * (ステータスバーの下)の塗り**にも使う。かつてアイコンの黒地に
     * 合わせて #000000 にしたところ、ライトモードでも上端が黒く残った。
     *
     * 今回ダークの地色 (#22272e) を入れても同じ事故にはならない。
     * `<meta name="theme-color">` を**静的に必ず出している**ので iOS は
     * そちらを見るし、ライトを選んだ端末では最初のペイント前に
     * THEME_INIT_SCRIPT が白へ書き換える (lib/theme.ts)。
     * ここが効くのは起動直後のスプラッシュだけで、既定のダークと揃う。
     */
    background_color: "#f2f2f7",
    theme_color: "#f2f2f7",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      // maskable: Android が独自の形に切り抜くときに使う。
      // 元画像は中央に余白があるので、切り抜かれてもロゴは残る
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
