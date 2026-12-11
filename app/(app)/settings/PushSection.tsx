"use client";

import { useCallback, useEffect, useState } from "react";

import { SettingsGroup } from "@/components/SettingsGroup";
import { GroupFooter, GroupHeader, Switch, groupClass } from "@/components/ui";
import {
  isIos,
  isStandalone,
  savePushSubscription,
  subscribePush,
} from "@/lib/push-client";
import { isNativeApp } from "@/lib/native";
import { useSchemaV2 } from "@/lib/schema-context";

import { NativeNotifySection } from "./NativeNotifySection";
import { createClient } from "@/lib/supabase/client";

/**
 * プッシュ通知の設定 (SPEC.md §6.6)
 *
 * **オン/オフは端末ごと**。同じ人が iPhone と PC で使えば購読は2つになり、
 * それぞれ別に切れる。DB の行も端末 (endpoint) 単位。
 *
 * iOS では**ホーム画面に追加したアプリから開いたときしか**購読できない。
 * Safari のタブで開いている間は `PushManager` 自体が存在しないので、
 * 「非対応」で終わらせず**やり方を書いて出す**。ここで黙って消えると、
 * 使えない理由が誰にも分からない。
 */

export interface PushPrefs {
  schedule: boolean;
  room: boolean;
  key: boolean;
  /** 掲示板の連絡 (§6.1.3 / v1.27) */
  message: boolean;
  /** 朝の「今日の予定」(§6.7.3 / v1.30) */
  reminder: boolean;
  /** 締切のリマインド (§6.7.3) */
  deadline: boolean;
  /** 3役からの告知 (§6.7.4) */
  announcement: boolean;
}

const CATEGORIES: {
  key: keyof PushPrefs;
  label: string;
  hint: string;
}[] = [
  {
    key: "announcement",
    label: "3役からの告知",
    hint: "サークル全体への大事な連絡",
  },
  {
    key: "reminder",
    label: "今日の予定",
    hint: "練習やイベントがある日の朝7時",
  },
  {
    key: "deadline",
    label: "締切",
    hint: "締切の日の朝。大事な締切は1週間前にも",
  },
  {
    key: "schedule",
    label: "練習日程の公開",
    hint: "折衝係がその月の予定を公開・更新したとき",
  },
  {
    key: "room",
    label: "練習場所の鍵",
    hint: "今日の練習場所が開錠・施錠されたとき",
  },
  {
    key: "key",
    label: "部室の鍵",
    hint: "部室の鍵の所持者が変わったとき",
  },
  {
    key: "message",
    label: "掲示板の連絡",
    hint: "練習場所・部室の鍵の欄に書き込みがあったとき",
  },
];

const DEFAULT_PREFS: PushPrefs = {
  schedule: true,
  room: true,
  key: true,
  message: true,
  reminder: true,
  deadline: true,
  announcement: true,
};

type Status = "checking" | "unsupported" | "ready";

/** カードに出す短い名前 (Figma B3「練習・鍵」) */
const SHORT_NAMES: Record<keyof PushPrefs, string> = {
  schedule: "練習",
  room: "鍵",
  key: "部室",
  message: "掲示板",
  reminder: "予定",
  deadline: "締切",
  announcement: "告知",
};

function summarize(categories: { key: keyof PushPrefs }[], prefs: PushPrefs): string {
  const on = categories.filter((c) => prefs[c.key]).map((c) => SHORT_NAMES[c.key]);
  if (on.length === 0) return "オン";
  // 練習と鍵をよく使うので先に出す
  const order = ["練習", "鍵", "予定", "締切", "告知", "部室", "掲示板"];
  const sorted = on.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return sorted.length > 2 ? `${sorted.slice(0, 2).join("・")}など` : sorted.join("・");
}

export function PushSection({ vapidPublicKey }: { vapidPublicKey: string }) {
  const [status, setStatus] = useState<Status>("checking");
  const [subscribed, setSubscribed] = useState(false);
  const [prefs, setPrefs] = useState<PushPrefs>(DEFAULT_PREFS);
  const schemaV2 = useSchemaV2();
  // 予定・締切・告知の通知は DB の 0020 から (v1.49。済んでいない DB では出さない)
  const categories = schemaV2
    ? CATEGORIES
    : CATEGORIES.filter((c) => c.key !== "reminder" && c.key !== "deadline" && c.key !== "announcement");
  const [denied, setDenied] = useState(false);
  const [standalone, setStandalone] = useState(true);
  const [ios, setIos] = useState(false);
  // iOS アプリ (Capacitor) の WebView には Web Push が無い (SPEC §2.3 / v1.37)
  const [native, setNative] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /** 今この端末が登録済みかを、ブラウザとDBの両方から見て揃える */
  const load = useCallback(async () => {
    const registration = await navigator.serviceWorker.register("/sw.js");
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      setSubscribed(false);
      return;
    }
    setSubscribed(true);

    // カテゴリの状態は DB 側が正。RLS で自分の行しか読めない
    const supabase = createClient();
    const { data } = await supabase
      .from("push_subscriptions")
      // 予定・締切・告知の列は 0020 から (v1.49)
      .select(
        schemaV2
          ? "notify_schedule, notify_room, notify_key, notify_message, notify_reminder, notify_deadline, notify_announcement"
          : "notify_schedule, notify_room, notify_key, notify_message",
      )
      .eq("endpoint", subscription.endpoint)
      .maybeSingle();

    if (data) {
      const row = data as unknown as {
        notify_schedule: boolean;
        notify_room: boolean;
        notify_key: boolean;
        notify_message: boolean | null;
        notify_reminder?: boolean | null;
        notify_deadline?: boolean | null;
        notify_announcement?: boolean | null;
      };
      setPrefs({
        schedule: row.notify_schedule,
        room: row.notify_room,
        key: row.notify_key,
        // 列を足す前に登録した端末は null で返る。既定はオン
        message: row.notify_message ?? true,
        reminder: row.notify_reminder ?? true,
        deadline: row.notify_deadline ?? true,
        announcement: row.notify_announcement ?? true,
      });
    }
  }, [schemaV2]);

  useEffect(() => {
    setStandalone(isStandalone());
    setIos(isIos());
    setNative(isNativeApp());
    setDenied(
      typeof Notification !== "undefined" && Notification.permission === "denied",
    );

    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !vapidPublicKey
    ) {
      setStatus("unsupported");
      return;
    }

    load()
      .catch((cause) => {
        console.error("[push] 状態を読めませんでした", cause);
      })
      .finally(() => setStatus("ready"));
  }, [load, vapidPublicKey]);

  /** 購読を作る。**許可を求めるのはボタンを押した直後だけ** (ブラウザの要件) */
  async function enable() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const permission = await subscribePush(vapidPublicKey, { ...DEFAULT_PREFS });
      if (permission !== "granted") {
        setDenied(permission === "denied");
        setError(
          "通知が許可されませんでした。端末の設定から許可し直してください。",
        );
        return;
      }
      setPrefs(DEFAULT_PREFS);
      setSubscribed(true);
      setNotice("この端末で通知を受け取ります");
    } catch (cause) {
      setError(
        `通知を登録できませんでした: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        // **サーバー側を先に消す。** ブラウザ側だけ先に解除して通信が失敗すると、
        // 届かない endpoint が残り続ける
        const res = await fetch("/api/push/unsubscribe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          setError(body?.error ?? "通知を解除できませんでした。");
          return;
        }
        await subscription.unsubscribe();
      }
      setSubscribed(false);
      setNotice("この端末への通知を止めました");
    } catch (cause) {
      setError(
        `通知を解除できませんでした: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function save(subscription: PushSubscription, next: PushPrefs) {
    await savePushSubscription(subscription, { ...next });
  }

  async function toggle(category: keyof PushPrefs) {
    const next = { ...prefs, [category]: !prefs[category] };
    // 押した瞬間に反映する。失敗したら元に戻す
    setPrefs(next);
    setError(null);
    setNotice(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        setPrefs(prefs);
        setSubscribed(false);
        setError("この端末の登録が切れています。もう一度オンにしてください。");
        return;
      }
      await save(subscription, next);
    } catch (cause) {
      setPrefs(prefs);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  // iOS アプリは端末で予約する通知 (SPEC §2.3.1 / v1.38)
  if (native) return <NativeNotifySection />;

  return (
    <SettingsGroup
      title="通知"
      icon="bell"
      summary={status === "ready" && subscribed ? summarize(categories, prefs) : "オフ"}
      hint="この端末だけの設定です。別の端末では別に登録が要ります。iPhone は、ホーム画面に追加したアイコンから開いたときだけ届きます。"
    >

      {error ? (
        <p role="alert" className="text-[15px] text-[var(--danger-fg)]">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="rounded-lg bg-[var(--surface)] px-3 py-2 text-[15px]">
          {notice}
        </p>
      ) : null}

      {status === "checking" ? (
        <p className="text-[15px] text-[var(--muted)]">確認しています…</p>
      ) : null}

      {status === "unsupported" ? (
        <div className="rounded-xl bg-[var(--cell)] px-4 py-3 text-[15px] text-[var(--muted)]">
          {ios && !standalone ? (
            <>
              <p className="font-bold">ホーム画面に追加すると使えます</p>
              <p className="mt-1 text-[var(--muted)]">
                iPhone では、Safari のタブで開いている間は通知を受け取れません。
                共有ボタン → 「ホーム画面に追加」でアプリとして追加し、
                そのアイコンから開いてこの画面をもう一度開いてください。
              </p>
            </>
          ) : (
            <p className="text-[var(--muted)]">
              この端末・ブラウザは通知に対応していません。
            </p>
          )}
        </div>
      ) : null}

      {/*
        通知の種類 (v1.31.12)。**オンにする前から一覧を見せる** — 何が届くのかが
        分からないとオンにする理由も分からない。オンにするまでは選べない状態で出す。
        v1.67 で Figma B3b の形 (受け取るもの → この端末) にした
      */}
      <section>
        <GroupHeader>受け取るもの</GroupHeader>
        <ul className={groupClass}>
          {categories.map((category) => (
            <li key={category.key} className="flex min-h-[52px] items-center gap-3 px-4 py-2">
              <span className="min-w-0 flex-1 text-[17px]">{category.label}</span>
              <Switch
                checked={subscribed ? prefs[category.key] : false}
                disabled={!subscribed || busy}
                label={`${category.label}。${category.hint}`}
                onChange={() => toggle(category.key)}
              />
            </li>
          ))}
        </ul>
      </section>

      {status === "ready" ? (
        <section>
          <GroupHeader>この端末</GroupHeader>
          <div className={groupClass}>
            <button
              type="button"
              role="switch"
              aria-checked={subscribed}
              onClick={subscribed ? disable : enable}
              disabled={busy}
              className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 text-left active:bg-[var(--fill)] disabled:opacity-50"
            >
              <span className="text-[17px]">この端末で受け取る</span>
              <span className="text-[17px] text-[var(--muted)]">{subscribed ? "オン" : "オフ"}</span>
            </button>
          </div>
          <GroupFooter>
            {denied
              ? "通知がブロックされています。端末の設定でこのサイトの通知を許可してから、もう一度押してください。"
              : "オフにすると、この端末だけ通知が止まります。"}
          </GroupFooter>
        </section>
      ) : null}
    </SettingsGroup>
  );
}
