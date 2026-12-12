"use client";

import { useState } from "react";

import { Sheet } from "@/components/Sheet";
import { ErrorMessage, pillButtonClass, pillSecondaryButtonClass } from "@/components/ui";
import { confirmAction } from "@/lib/confirm";
import type { InviteDays, OpenInvite } from "@/lib/invites";
import { formatAsTokyoDateTime } from "@/lib/time";
import { showToast } from "@/lib/toast";

const DAY_LABELS: Record<InviteDays, string> = { 7: "1週間", 14: "2週間", 30: "1か月" };
const DAY_OPTIONS: InviteDays[] = [7, 14, 30];

type Action = { action: "issue"; days: InviteDays } | { action: "days"; days: InviteDays } | { action: "stop" };

/**
 * 新メンバーの招待 (Figma D6)。上に今のURLのカード(受付の状態・期限・登録した人数・
 * URL・コピー・共有)、下に「このURL」(期限・作り直す・受付を止める)。
 */
export function InvitesClient({
  initialInvite,
  unavailable,
  demo = false,
}: {
  initialInvite: OpenInvite | null;
  unavailable: boolean;
  demo?: boolean;
}) {
  const [invite, setInvite] = useState(initialInvite);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [daysOpen, setDaysOpen] = useState(false);
  const [newDays, setNewDays] = useState<InviteDays>(14);

  const expired = invite ? Date.parse(invite.expiresAt) <= Date.now() : false;
  const open = invite !== null && !expired;
  const until = invite ? formatAsTokyoDateTime(invite.expiresAt).split(" ")[0] : "";

  async function send(body: Action): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      if (demo) {
        setInvite((current) => demoApply(current, body));
        return true;
      }
      const res = await fetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(result.error ?? "保存できませんでした。");
        return false;
      }
      setInvite(result.invite ?? null);
      return true;
    } catch {
      setError("通信に失敗しました。電波状況を確認してください。");
      return false;
    } finally {
      setPending(false);
    }
  }

  async function copy() {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      showToast("URLをコピーしました");
    } catch {
      setError("コピーできませんでした。URLを長押ししてコピーしてください。");
    }
  }

  async function share() {
    if (!invite) return;
    if (!navigator.share) {
      await copy();
      return;
    }
    await navigator.share({ title: "Final Flash に参加", url: invite.url }).catch(() => undefined);
  }

  async function remake() {
    if (
      !(await confirmAction({
        message: "URLを作り直すと、今のURLは使えなくなります。新しいURLを共有し直してください。",
        confirmLabel: "作り直す",
      }))
    ) {
      return;
    }
    if (await send({ action: "issue", days: invite?.validDays ?? newDays })) showToast("URLを作り直しました");
  }

  async function stop() {
    if (
      !(await confirmAction({
        message: "受付を止めると、今のURLから登録できなくなります。",
        confirmLabel: "受付を止める",
        destructive: true,
      }))
    ) {
      return;
    }
    if (await send({ action: "stop" })) showToast("受付を止めました");
  }

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 pb-8 pt-2">
      <h1 className="text-[34px] font-bold leading-tight">新メンバーの招待</h1>

      {unavailable ? (
        <p role="alert" className="rounded-[20px] bg-[var(--cell)] px-4 py-4 text-[15px] text-[var(--muted)]">
          招待URLの準備ができていません(migration 0039 が未適用です)。
        </p>
      ) : invite ? (
        <section className="space-y-4 rounded-[20px] bg-[var(--cell)] p-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-semibold ${
                open ? "bg-[var(--success-bg)] text-[var(--success-fg)]" : "bg-[var(--fill)] text-[var(--muted)]"
              }`}
            >
              <span aria-hidden className="h-2 w-2 rounded-full bg-current" />
              {open ? "受付中" : "期限切れ"}
            </span>
            <span className="text-[15px] text-[var(--muted)]">
              {until}まで ・ {invite.signupCount}人が登録
            </span>
          </div>
          <div className="flex items-center gap-2 rounded-[12px] bg-[var(--fill)] px-3 py-3 text-[15px]">
            <LinkIcon />
            <span className="min-w-0 flex-1 select-all truncate">{invite.url.replace(/^https?:\/\//, "")}</span>
          </div>
          <div className="flex gap-3">
            <button type="button" onClick={copy} disabled={!open} className={`${pillButtonClass} h-11 text-[16px]`}>
              コピー
            </button>
            <button type="button" onClick={share} disabled={!open} className={`${pillSecondaryButtonClass} h-11 text-[16px]`}>
              共有
            </button>
          </div>
        </section>
      ) : (
        <section className="space-y-4 rounded-[20px] bg-[var(--cell)] p-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--fill)] px-2.5 py-1 text-[13px] font-semibold text-[var(--muted)]">
            <span aria-hidden className="h-2 w-2 rounded-full bg-current" />
            停止中
          </span>
          <div className="flex items-center justify-between gap-3 text-[16px]">
            <span>期限</span>
            <select
              value={newDays}
              onChange={(event) => setNewDays(Number(event.target.value) as InviteDays)}
              className="rounded-lg bg-[var(--fill)] px-3 py-1.5 text-[16px]"
              aria-label="期限"
            >
              {DAY_OPTIONS.map((days) => (
                <option key={days} value={days}>
                  {DAY_LABELS[days]}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={pending}
            onClick={() => void send({ action: "issue", days: newDays }).then((ok) => ok && showToast("URLを作りました"))}
            className={pillButtonClass}
          >
            招待URLを作る
          </button>
        </section>
      )}

      <ErrorMessage>{error}</ErrorMessage>

      {invite && !unavailable ? (
        <section>
          <h2 className="px-4 pb-1.5 text-[13px] text-[var(--muted)]">このURL</h2>
          <div className="overflow-hidden rounded-[20px] bg-[var(--cell)]">
            <button
              type="button"
              onClick={() => setDaysOpen(true)}
              disabled={pending}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 text-left text-[17px] active:bg-[var(--fill)]"
            >
              <span>期限</span>
              <span className="text-[var(--muted)]">{DAY_LABELS[invite.validDays]} ›</span>
            </button>
            <div className="ml-4 h-px bg-[var(--separator)]" />
            <button
              type="button"
              onClick={remake}
              disabled={pending}
              className="block w-full px-4 py-2.5 text-left active:bg-[var(--fill)]"
            >
              <span className="block text-[17px] text-[var(--tint)]">作り直す</span>
              <span className="block text-[13px] text-[var(--muted)]">今のURLは使えなくなります</span>
            </button>
            <div className="ml-4 h-px bg-[var(--separator)]" />
            <button
              type="button"
              onClick={stop}
              disabled={pending}
              className="flex min-h-[48px] w-full items-center px-4 text-left text-[17px] text-[var(--danger-solid)] active:bg-[var(--fill)]"
            >
              受付を止める
            </button>
          </div>
          <p className="px-4 pt-2 text-[13px] text-[var(--muted)]">
            URLを知っている人は誰でも登録できます。サークルのLINEなど、メンバーだけの場所に貼ってください。
          </p>
        </section>
      ) : null}

      {daysOpen && invite ? (
        <Sheet title="期限" onClose={() => setDaysOpen(false)}>
          <div className="overflow-hidden rounded-[14px] bg-[var(--cell)]">
            {DAY_OPTIONS.map((days, index) => (
              <button
                key={days}
                type="button"
                disabled={pending}
                onClick={async () => {
                  if (await send({ action: "days", days })) setDaysOpen(false);
                }}
                className={`flex min-h-[48px] w-full items-center justify-between px-4 text-left text-[17px] active:bg-[var(--fill)] ${
                  index > 0 ? "border-t border-[var(--separator)]" : ""
                }`}
                aria-pressed={invite.validDays === days}
              >
                {DAY_LABELS[days]}
                {invite.validDays === days ? <span className="text-[var(--tint)]">✓</span> : null}
              </button>
            ))}
          </div>
          <p className="px-1 pt-2 text-[13px] text-[var(--muted)]">URLを作った日から数えます。</p>
        </Sheet>
      ) : null}
    </main>
  );
}

function demoApply(current: OpenInvite | null, body: Action): OpenInvite | null {
  if (body.action === "stop") return null;
  const now = Date.now();
  if (body.action === "issue") {
    return {
      token: "NewDemoNewDemoNewDemo0",
      url: "https://example.com/join/NewDemoNewDemoNewDemo0",
      expiresAt: new Date(now + body.days * 86_400_000).toISOString(),
      validDays: body.days,
      signupCount: 0,
    };
  }
  if (!current) return null;
  const created = Date.parse(current.expiresAt) - current.validDays * 86_400_000;
  return { ...current, validDays: body.days, expiresAt: new Date(created + body.days * 86_400_000).toISOString() };
}

function LinkIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-[var(--muted)]" aria-hidden>
      <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
    </svg>
  );
}
